use tauri::{Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder};

fn screen_capture_path() -> std::path::PathBuf {
    std::env::temp_dir().join("blackhole-break-screen.jpg")
}

/// Captures the main monitor so the overlay shader can gravitationally lens
/// the real screen content into the black hole. On macOS this needs the
/// Screen Recording permission (System Settings → Privacy & Security).
#[cfg(target_os = "macos")]
fn capture_screen(path: &std::path::Path) -> bool {
    std::process::Command::new("screencapture")
        .args(["-x", "-m", "-t", "jpg"])
        .arg(path)
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

#[cfg(not(target_os = "macos"))]
fn capture_screen(_path: &std::path::Path) -> bool {
    // Not implemented on this platform; the overlay falls back to rendering
    // the black hole without lensed screen content.
    false
}

/// Creates the fullscreen, transparent, always-on-top black hole overlay.
/// `break_seconds` and `swallow_seconds` are forwarded to the overlay route
/// through the URL so the overlay window is self-contained.
#[tauri::command]
async fn show_overlay(
    app: tauri::AppHandle,
    break_seconds: u32,
    swallow_seconds: u32,
) -> Result<(), String> {
    if let Some(existing) = app.get_webview_window("overlay") {
        let _ = existing.set_focus();
        return Ok(());
    }

    // Capture before the window exists so the shot is of the bare desktop.
    let shot = screen_capture_path();
    let _ = std::fs::remove_file(&shot);
    capture_screen(&shot);

    let url = format!("index.html#/overlay?break={break_seconds}&swallow={swallow_seconds}");
    let window = WebviewWindowBuilder::new(&app, "overlay", WebviewUrl::App(url.into()))
        .title("Break")
        .transparent(true)
        .decorations(false)
        .shadow(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .visible_on_all_workspaces(true)
        .accept_first_mouse(true)
        .focused(true)
        .build()
        .map_err(|e| e.to_string())?;

    if let Ok(Some(monitor)) = window.primary_monitor() {
        let pos = monitor.position();
        let _ = window.set_position(PhysicalPosition::new(pos.x, pos.y));
        let _ = window.set_size(*monitor.size());
    }
    let _ = window.set_focus();

    Ok(())
}

/// Returns the pre-overlay screenshot as a data URL, or None if capture
/// failed (no permission / unsupported platform).
#[tauri::command]
async fn get_screen_image() -> Result<Option<String>, String> {
    use base64::{engine::general_purpose::STANDARD, Engine};
    match std::fs::read(screen_capture_path()) {
        Ok(bytes) => Ok(Some(format!(
            "data:image/jpeg;base64,{}",
            STANDARD.encode(bytes)
        ))),
        Err(_) => Ok(None),
    }
}

#[tauri::command]
async fn close_overlay(app: tauri::AppHandle) -> Result<(), String> {
    let _ = std::fs::remove_file(screen_capture_path());
    if let Some(window) = app.get_webview_window("overlay") {
        window.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .invoke_handler(tauri::generate_handler![
            show_overlay,
            close_overlay,
            get_screen_image
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

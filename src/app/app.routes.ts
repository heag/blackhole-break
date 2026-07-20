import { Routes } from "@angular/router";
import { SettingsComponent } from "./settings/settings.component";
import { OverlayComponent } from "./overlay/overlay.component";

export const routes: Routes = [
  { path: "", component: SettingsComponent },
  { path: "overlay", component: OverlayComponent },
];

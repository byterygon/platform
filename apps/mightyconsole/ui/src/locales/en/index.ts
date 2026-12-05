// English, compiled into the main chunk (DOC-26 §3.3): one file per area, an i18next namespace each.
import admin from "./admin.json";
import common from "./common.json";
import dialogs from "./dialogs.json";
import echo from "./echo.json";
import errors from "./errors.json";
import messaging from "./messaging.json";
import nats from "./nats.json";
import network from "./network.json";
import settings from "./settings.json";
import shell from "./shell.json";
import signIn from "./signIn.json";
import ui from "./ui.json";
import workspaces from "./workspaces.json";

export const EN = { admin, common, dialogs, echo, errors, messaging, nats, network, settings, shell, signIn, ui, workspaces };

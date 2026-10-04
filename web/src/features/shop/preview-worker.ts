/** The render worker for the shop's previews (see `core/offscreen`). */
import { serveJobs } from "../../core/offscreen/serve";
import { PREVIEW_JOBS } from "./preview-job";

serveJobs(PREVIEW_JOBS);

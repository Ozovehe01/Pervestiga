// Where server runs execute: the one module API routes call for them. A run is a Modal Sandbox
// (./modal.ts holds everything Modal-specific: images, volumes, network rules, GPUs), or, when the
// cell says so, a job on the user's own Hugging Face account (./hf-jobs.ts), told apart by the run's
// id. Another provider replaces modal.ts and keeps these names; the routes, the run rules
// (run-prep.ts) and the client don't change.
import { isOwnRun, jobEnded, jobLive, startJob, stopJob, type OwnAccess } from "./hf-jobs";
import { liveStatus as modalStatus, sandboxEnded, sandboxRunning, stopOnModal } from "./modal";

export {
  runOnModal as runAndWait, // run, and answer with the result (up to SYNC_MAX_TIMEOUT_SEC)
  startOnModal as startInBackground, // start; the run posts its result to /api/runs/<id>/complete
  listLabOnModal as listLab, // what the user's lab storage holds (the Models library)
  labDownloadOnModal as labDownload, // a short-lived private download of one lab path
  findMachine, // the user's cloud machine, when it is running (machine.ts asks it)
  startMachine, // … and one started
  otherMachines, // the ones running beside it
  MACHINE_LIFE_S,
  type CloudMachine,
  type MachineStart,
  deleteUserVolumes, // a deleted account's own storage (lab, download cache)
} from "./modal";
/** As startInBackground, on the user's own account. */
export const startOnOwnAccount = startJob;

/** The user's permission to use their own account, read only for a run that is there. */
type Own = () => Promise<OwnAccess | null>;
const nobody: Own = async () => null;

/** What a background run is doing now (its status), or null. */
export const liveStatus = async (id: string, own = nobody): Promise<unknown | null> => (isOwnRun(id) ? jobLive(id, await own()) : modalStatus(id));

/** Whether a background run's machine still exists. */
export const isRunning = async (id: string, own = nobody): Promise<boolean> => (isOwnRun(id) ? (await jobEnded(id, await own())) === null : sandboxRunning(id));

/** Why a run on the user's own account is over, while it is still down as running; null when it isn't over, or isn't there. */
export const endedOnOwnAccount = async (id: string, own = nobody): Promise<string | null> => (isOwnRun(id) ? jobEnded(id, await own()) : null);

/** Whether its machine has certainly ended. One on the user's own account answers through endedOnOwnAccount. */
export const machineEnded = async (id: string): Promise<boolean> => !isOwnRun(id) && sandboxEnded(id);

/** Stops a background run. False when it couldn't be told to: it then goes on to its time limit. */
export const stopRun = async (id: string, own = nobody): Promise<boolean> => {
  if (isOwnRun(id)) return stopJob(id, await own());
  await stopOnModal(id);
  return true;
};

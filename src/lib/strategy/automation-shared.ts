export const AUTOMATION_FREE_TIER_NOTE =
  "Free plans can limit scheduled function invocations or skip a run. Automation is once daily after the closing-price update, not a 15-minute poller; when a run is attempted, skip reasons are kept in the execution log.";

export const AUTOMATION_FILL_NOTE =
  "Signals use the previous session's close and fill at the next session's opening price. No real-money order is sent.";

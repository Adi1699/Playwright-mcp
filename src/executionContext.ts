export const isTemporaryExecution =
  String(process.env.is_temporary).toLowerCase() === "true";

export const EXECUTION_STEPS_TABLE = isTemporaryExecution
  ? "temporary_execution_steps"
  : "execution_steps";

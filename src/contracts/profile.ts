// Private resources for one project launch. Keep MCP values out of Run and Spec.
export interface WorkProfile {
  cwd: string;
  root: string;
  instructions?: string;
  instructionsFile?: string;
  skills?: string;
  mcp?: string;
  // Shared by the conversations in General. The file does not have to exist.
  notes?: string;
}

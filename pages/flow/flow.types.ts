/**
 * One node of a flow diagram.
 *
 * A "flow" is an ordered list of these. The order is the canonical execution
 * order (NOT the numeric order of the diagram's data-ids). `FlowPage` uses the
 * list to read each node's status by LABEL, find the resume point and decide
 * which steps to skip.
 */
export interface FlowStepDef {
  /** The diagram node id, e.g. "node-6". */
  dataId: string;
  /** Human readable step name, e.g. "Create Snapshot". */
  label: string;
  /** Lower-case text fragments used to find this node in the diagram. */
  keywords: string[];
}

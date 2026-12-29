export const OTHER_ROSTER_STAGES = ['NOT_STARTED', 'NOT_STUDYING', 'COMPLETED'];

export function rosterStageGroup(stage: string) {
  return OTHER_ROSTER_STAGES.includes(stage) ? 'OTHER' : stage;
}

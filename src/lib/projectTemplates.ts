/** Starter plans for the new-project wizard. They become a plan DRAFT the user adopts or discards; nothing is active until adopted. */
export interface ProjectTemplate { id: string; label: string; steps: string[] }
export const PROJECT_TEMPLATES: ProjectTemplate[] = [
  { id: 'blank', label: 'Blank', steps: [] },
  { id: 'website', label: 'Website', steps: ['Define goal and audience', 'List pages and content', 'Pick domain and hosting', 'Design the layout', 'Build the pages', 'Test on phone and desktop', 'Publish', 'Check results after one week'] },
  { id: 'campaign', label: 'Campaign', steps: ['Set the goal and the number to hit', 'Pick the audience and channel', 'Write the message', 'Prepare visuals', 'Schedule posts', 'Launch', 'Review results and adjust'] },
  { id: 'app', label: 'App or tool', steps: ['Write what it must do (3 to 5 points)', 'Sketch the main screens', 'Build the smallest working version', 'Test with real use', 'Fix the top problems', 'Release', 'Collect feedback'] },
  { id: 'event', label: 'Event', steps: ['Set date, place and budget', 'Make the guest list', 'Book the place and suppliers', 'Send invitations', 'Prepare the program', 'Run the event', 'Follow up and review'] },
];
export const templateById = (id: string): ProjectTemplate | undefined => PROJECT_TEMPLATES.find((t) => t.id === id);

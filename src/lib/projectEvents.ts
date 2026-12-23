/** Tell the project header that something it shows has been saved. */
export const notifyProjectChanged = () => window.dispatchEvent(new Event('project-changed'))

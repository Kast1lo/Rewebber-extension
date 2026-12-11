// Stub without AI: for testing the extension before Ollama is installed.
// Block ids are unknown here, so roles are empty (-1) and only the design applies.
export async function generate() {
  return {
    siteType: 'other', main: -1, header: -1, nav: -1, sidebar: [], footer: -1, junk: [],
    font: 'sans', headingFont: 'sans', baseSize: 18, width: 'medium', density: 'normal', radius: 8,
  };
}

export const name = 'mock';

/** Global app state shared by all pages. */
export const state = {
  user: null,
  config: { recaptchaSiteKey: '', mailMode: 'console', production: false },
  badges: { inbox: 0, messages: 0 }
};

/*
 * LiveMena TV settings for the page itself. Content settings live in the Google Sheet.
 *
 * backendSealed: the Apps Script web app address and backend key, locked with the TV code
 *   (see tvcode.js). Make it with the Sheet menu 📺 LiveMena TV → Make a new TV code, then
 *   put it here with: sh tools/set-tv-code.sh  (or paste the setup line over the one below).
 *   Without the code it can't be opened, so this public file reveals nothing.
 * The TV code is NOT stored here (this file is public). Type it on the TV once, either as
 *   https://<your-site>/#yourtvcode   or by pressing OK on the remote on the clock screen,
 * and the TV remembers it.
 */
window.LMTV_CONFIG = {
  backendUrl: '',        // leave empty: the address is sealed below and only opens with the TV key
  backendSealed: 'Ak2TCcrnnk6hgMyhqpIA9GtolHkxNhRUxea11N8wiMN0mK2xQygicO2AV0+ypvzPGS4Mv70DipvwRJZPYhO/8y1nnHBRfhCVR7V1x9s3QLhXc4S/ruvn5d6oX33ruu5Vi2tHJrPo3g/NKcMLmvprd+tM9wuyWQSaMmtNrgva6YQFu1CtVmHbqi+IoFYi5o7N0qiOXVATqsKckC3v8xZt2xavQsxkExl89F0/5JhG4HGxO3E1lPVEXUGuNy1FGiVLXheaO+UADXJsu/WQGrlL0A==',
  refreshMinutes: 5,     // how often the TV asks the backend for new data
  reloadMinutes: 60,     // full page reload (only when the internet is up)
  logoUrl: '',           // leave empty to use the LiveMena badge
  font: 'Poppins'        // any Google Font name; try others on the TV with ?font=Outfit
};

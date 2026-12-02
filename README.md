# Lost & Found - Milestone 2

- `lost_and_found_v2/lost_and_found_v2.py` - upgraded Python tracker (SQLite, functions, validation, smarter matching). Run: `python lost_and_found_v2.py`
- `lost_and_found_v2/test_lost_and_found.py` - 8 unit tests. Run: `python test_lost_and_found.py`
- `website/` - upgraded site. Open `index.html`. Staff password (demo only): `staff@bennett` (set at the top of `script.js`).
- `Lost_and_Found_Milestone2.pptx` - milestone 2 presentation.

## New in this version (website)
- **Send a Message** (staff mode only) - each report card has a "Send a Message" button for logged-in staff. Staff type a message and it opens their email app (or SMS app, if the reporter gave a phone number) already addressed to the contact the reporter entered in the report. Staff just press Send.
- **Forgot password** - "Forgot password?" on the Staff Login box. Staff answer the security question "What is the name of your Python teacher?" (answer set as `SECURITY_ANSWER` at the top of `script.js`, not case-sensitive) and then choose a new password (6+ characters).
- Note: this is a front-end-only demo (no server), so the site cannot send emails/SMS by itself, and the password and answer are not truly secure.

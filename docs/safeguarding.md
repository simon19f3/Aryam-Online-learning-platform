# Safeguarding and privacy

Public registration accepts an age category. Minors cannot sign in while MINOR_POLICY_VERSION is empty. The login and session checks require an email-verified, active account and a current verified consent record for that exact policy version. Do not treat self-declared age as proof of eligibility.

Before enabling minors, the institution must approve and document the applicable jurisdiction, threshold for a minor, identity and guardian verification procedure, privacy notice, supervision rules, escalation contacts and retention periods. The school verifies guardians outside the app. An administrator records verification or revocation under Students → Consent. No automatic guardian email or evidence collection is configured. Change the policy version when new authorization is required.

Independent practice is enabled by default for new lessons. Clear the checkbox when continuous supervision is required. Review every scheduled lesson before enrolling a supervised population. Teachers are visible participants. Students can ask for assistance and report a participant. Review Reports promptly, assign the response under the institution’s incident process, and mark resolved only when addressed. Use **End lesson** for an emergency. Keep a response team available whenever rooms are active.

Chat is classroom-wide. Contact details are excluded from participant and sender projections. Do not enter contact information in public display names or messages. Private messaging, remote microphone activation and recording are outside this release. Application controls cannot prevent a user from recording with another device.

The default chat retention is 90 days. The cleanup job deletes expired messages hourly. Suspension revokes sessions and admissions. Anonymization replaces identifying account fields, clears messages and notifications, invalidates uploads for cleanup, and keeps pseudonymous connection, moderation, report and audit rows. Review free-text reports, notification text sent to others, email provider records, development mail, logs and backups separately for residual personal information and approved retention obligations. Test the complete procedure before processing real student data.

Use the [institutional decision form](approval-record.md) to track the outstanding policy decisions. The API also rejects unknown age classifications, blank policy versions, missing verification dates and consent records marked revoked.

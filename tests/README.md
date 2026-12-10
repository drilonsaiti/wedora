# Wedora checks

Run `npm test` for mocked action and pure-logic tests. These tests cover Auth, guest seating, RSVP credential resolution, image detection, signed upload sessions, CSP and wedding provisioning.

Run `npm run test:db` to replay both bootstrap SQL files and every migration using in-memory PostgreSQL. The fixture provides minimal Auth and Storage schemas. Assertions exercise grants, seating assignments, archived objects and RSVP transactions without a network connection.

Run `npm run test:i18n` to compare translation keys across all seven locales. The check verifies key presence and does not evaluate translation meaning.

Before production deployment, verify real Supabase Auth, Storage, PostgREST, Vercel scheduling and a simultaneous multi-client workload on a disposable staging project. The embedded database checks SQL behavior without emulating those services.

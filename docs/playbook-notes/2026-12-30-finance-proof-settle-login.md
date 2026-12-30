# Finance standalone proof: wait for the sign-in page, not the first account-host load

## What happened
The live run of `scripts/standalone-proof.mjs --live` against finance.fawxzzy.com (build 712a980) failed one check:
"the sign-in page is the login page for Finance (app=finance)". The cold launch was correct. The proof judged the page at the
first `load` on account.fawxzzy.com, which is `/oauth/authorize`, a neutral splash that shows a Mazer logo for about a second,
before the portal redirects to `/login?app=finance&returnTo=%2Foauth%2Fauthorize`.

## Root cause pattern
A proof that stops at "reached the other host" instead of "reached the page the rule promises" races any intermediate page.
The fake account server answered `/login` directly, so the local 44/44 run could never see the race.

## Fix
`settle()` now also waits (20 s, never fatal) for `pathname === '/login'` on the account host before the snapshot.

## Evidence
- Settled live capture (WebKit iPhone standalone emulation): `https://account.fawxzzy.com/login?app=finance&returnTo=%2Foauth%2Fauthorize`,
  Finance v2 logo, lime accent, Welcome, Sign in.
- Mazer logo on the intermediate `/oauth/authorize` splash is a portal (FawxzzyWeb) wart: not changed here, listed as a follow-up.

## Lesson
Judge the page the rule promises, with a bounded wait on the real URL. A fake that skips the intermediate hop hides this class.

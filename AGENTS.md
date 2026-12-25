# AGENTS.md

Remove=22 is a single-file userscript (`remove-22.user.js`). It strips Amazon
associate tags that end in `-22` and common tracking parameters from links and
from the page URL, and turns `sjv.io` affiliate links into Google searches.

## Scope

The script removes two things: `-22` tags and the tracking parameters most
sites share (`utm_*` plus the click IDs of the big ad platforms in
`TRACKING_KEY`). Leave the long tail of vendor-specific parameters to dedicated
tools such as ClearURLs or AdGuard. That keeps `TRACKING_KEY` stable for years
at a time. `AFFILIATE_TAG` matches only `-22` on purpose.

`shem` is the one exception in `TRACKING_KEY`: it is undocumented and not an ad
click ID, but it shows up on links to many unrelated sites.

The one replacement is `SJV_AFFILIATE`: a `<shop>.sjv.io` link becomes a Google
search for the shop and the link text.

## Userscript header

- Violentmonkey and Greasemonkey identify an installed script by `@namespace`
  plus `@name`, so a user who installs a renamed script gets a second copy.
  Keep `@namespace` fixed, and rename `@name` only when the scope changes.
- Bump `@version` with every user-visible change. Managers update only when
  the version increases.

## Exception lists

- `UNTOUCHABLE`: URLs whose embedded destination must stay byte-for-byte,
  because a signature covers it or because the URL is an identifier. Nothing
  is rewritten there.
- `KEEPS_TRACKING`: sites that break without their tracking parameters. The
  `-22` tag is still removed there. The list mirrors AdGuard's URL Tracking
  filter. To refresh it, read the `utm_*` and click-ID entries in these two
  files and bring the hosts across:

  ```sh
  dir=repos/AdguardTeam/AdguardFilters/contents/TrackParamFilter/sections
  raw="Accept: application/vnd.github.raw"
  gh api -H "$raw" "$dir/allowlist.txt"
  gh api -H "$raw" "$dir/general_url.txt" | grep denyallow
  ```

## amzn.to expansion

The only network access is expanding `amzn.to`. It sends a cookieless `HEAD`
with `redirect: "manual"`, so Amazon never sees the request. Other managers,
and Tampermonkey before 5.3.2, follow the redirect anyway, so
`stopsAtRedirect()` limits expansion to Tampermonkey 5.3.2 and later. The
script requests only the shortener; a redirect to any other host ends the
expansion.

## Done means

- Every behaviour change has a test in `test/userscript.test.js`, built on
  `cleanLink()` or `run()`.
- `pnpm test` and `pnpm check` pass. Biome formats `README.md` too;
  `pnpm exec biome check --write .` applies its fixes.
- `README.md` (Japanese) matches the code: its section 取り除くもの lists
  everything the script removes and names the `KEEPS_TRACKING` source. The
  README describes removals and the `sjv.io` replacement only; `CONFIG` is
  documented by its comments in the source.

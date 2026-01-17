The app failed in CI. Please fix the errors.

Please look at the scripts in ./package.json
If you need to you can also look at any code or file that is directly or indirectly referenced there.

Because the app does not work atm. If you are unsure how something is supposed to work the do this:
* read all specs in docs/specs
* if you are still unsure: please don't change anything but consult with me on how to proceed.

The main entry point for verifying the app is (using a 90 sec timeout):
npm run verify

You can also use the individual scripts to save time.
* test
* lint
* build

In the future when you change something please always use this method for finding out if there are still errors in the code that would fail in CI.



Atm the app fails in CI. Please fix the errors.


How can we make this into a real cli package?

## Docker based private package server :)
private package server in a docker container

what do we need in package.json ?
* pack ? publish ?

## Consumers should be able to
npm i -D @w23/asimov-cli
npx asimov-cli-bundle ...
npx asimov-cli-unbundle



######## UNUSED

please create two shell scripts in ./scripts
## bundle.sh
* Usage: bundle.sh [--dest DIR] [--label LABEL] [--overwrite] -- <path...>
* Default dest: ./bundle_out (created if missing)
* Default label: derived from input paths:
  * normalize to relative paths (from cwd), sort, join with +
  * mangle to [a-z0-9._-] (others → _, / → __)
  * truncate to 80 chars
  * append --<hash8> of the normalized input list
* Filename: <YYYY-MM-DD--HH-MM-SS>--<label>.md (local time)
* Collision policy: if file exists → fail unless --overwrite



should be calle like so:
./scripts/bundle.sh <directories and/or file(s) to bundle> [--dest <destination dir>] [--label <label for filename>]
bundle.sh [--dest DIR] [--label LABEL] -- <paths...>

if no <destination dir> is given then the bundle file should be placed in ./bundle_out
if no <label for filename> is given then the label should be a save mangled version of the given directories or files.

the filename of the bundle is <YYYY-MM-DD--HH-MM-SS>--<label for filename>.md
<YYYY-MM-DD--HH-MM-SS> is the current timestamp.

For mangling:
* label base: join basenames with +
* sanitize: replace spaces with _, replace path separators with __, drop others
* truncate to N chars (40 for now)
* append --<hash8> derived from full canonical input list (sorted)


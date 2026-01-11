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
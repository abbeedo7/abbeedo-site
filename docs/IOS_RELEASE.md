# Native iOS updates

The native app checks `https://www.abbeedo.com/ios-updates.json`. Leave `latest` as `null` until the signed IPA is live and has been tested on an eligible iPhone.

When an iOS release is ready:

1. Sign it with the identity and provisioning profile intended for the devices receiving it. Keep bundle identifier `com.abbeedo.iptv` and increment the numeric build.
2. Verify the signed IPA and its installation over the previous build. Publish it as the HTTPS asset `ABBEEDO-iOS-<version>-signed.ipa` under `abbeedo7/abbeedo-site/releases/download/ios-v<version>/`. Use an iOS release that does not replace the latest Android/Windows release.
3. Compare the download's SHA-256 to the signed IPA. Set `latest` in `public/ios-updates.json` to an object with `version`, numeric `build`, `bundleIdentifier`, `minimumOS` (such as `17.0`), `downloadURL`, `sha256`, `notesAR` and `notesEN`. Deploy the manifest and confirm the public response.

The update page and local notification are generated from the same eligible release. The app checks while open and schedules opportunistic app refresh with iOS when update alerts are enabled. App refresh and notification permissions are controlled by iOS. The HTTPS link delivers the signed file for installation through the owner's distribution method. Older builds can read general announcements through their existing feed.

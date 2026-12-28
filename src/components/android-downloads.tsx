import { versionName } from "../../config/android-release.json";

export function AndroidDownloads() {
  return (
    <div className="space-y-2">
      <a href="/api/app/latest/apk" className="font-semibold text-cream underline underline-offset-4">
        Download Groove for Android
      </a>
      {/* Offer the alternate signature only while its matching release is current. */}
      {versionName === "0.42.6" && (
        <details className="text-sm leading-6 text-mist">
          <summary className="cursor-pointer">Installation failed on Android 8–12L?</summary>
          <p className="mt-2">Keep Groove installed. Open the compatibility APK and choose Update.</p>
          <p>On Android 13 or later, use the standard download above.</p>
          <a
            className="inline-block py-2 font-semibold text-cream underline underline-offset-4"
            href="https://github.com/raunak-wtf/groove/releases/download/v0.42.6/Groove-0.42.6-Android8-12.apk"
          >
            Download v0.42.6 for Android 8–12L
          </a>
        </details>
      )}
    </div>
  );
}

package openpantry.apps

import android.content.Intent
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Launchable-app lookup for the grocery hand-off.
 *
 * The share sheet shows the user's own grocery app, which they pick once from
 * every app that opens from the launcher. No hardcoded list, so it works in any
 * country with any app, including ones we have never heard of.
 */
class OpenPantryAppsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("OpenPantryApps")

    AsyncFunction("getLaunchableApps") { promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("ERR_NO_CONTEXT", "App context is unavailable", null)
        return@AsyncFunction
      }

      val pm = context.packageManager
      val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
      val resolved = pm.queryIntentActivities(launcher, 0)

      val self = context.packageName
      val blocked = setOf(
        "com.android.systemui",
        "com.android.settings",
        "com.android.system",
        "com.android.launcher3",
      )

      val apps = resolved
        .mapNotNull { info ->
          val pkg = info.activityInfo.packageName
          val label = info.loadLabel(pm)?.toString()
          if (pkg == self || pkg in blocked || label.isNullOrBlank()) {
            null
          } else {
            mapOf("label" to label, "packageName" to pkg)
          }
        }
        .distinctBy { it["packageName"] }
        .sortedBy { (it["label"] as String).lowercase() }

      promise.resolve(apps)
    }

    Function("openApp") { packageName: String ->
      val context = appContext.reactContext
      if (context != null) {
        val intent = context.packageManager.getLaunchIntentForPackage(packageName)
        if (intent != null) {
          intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
          context.startActivity(intent)
        }
      }
      return@Function
    }

    /**
     * True when this APK was built from the `fdroid` flavor (not the GitHub
     * release flavor). F-Droid builds must not self-update, so the update
     * checker is disabled at runtime on those builds.
     */
    Function("isFdroidBuild") {
      val context = appContext.reactContext
      if (context == null) {
        false
      } else {
        val id = context.resources.getIdentifier("openpantry_fdroid", "bool", context.packageName)
        id != 0 && context.resources.getBoolean(id)
      }
    }
  }
}

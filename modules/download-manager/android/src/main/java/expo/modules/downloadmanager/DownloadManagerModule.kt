package expo.modules.downloadmanager

import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Android's system DownloadManager: saves straight into the public Downloads
 * folder (no folder picker, no storage permission on Android 10+) and shows the
 * usual "Download complete" notification, which opens the file when tapped.
 */
class DownloadManagerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()
  private val dm: DownloadManager
    get() = context.getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager

  override fun definition() = ModuleDefinition {
    Name("DownloadManager")

    /** Starts a download and returns its id. */
    AsyncFunction("enqueue") { url: String, fileName: String, title: String, mimeType: String, headers: Map<String, String> ->
      val req = DownloadManager.Request(Uri.parse(url))
        .setTitle(title)
        .setDescription(fileName)
        .setMimeType(mimeType)
        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        // Public Downloads folder; no permission needed from Android 10
        req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName)
      } else {
        // Older Android would need storage permission for public Downloads;
        // use the app's own Downloads folder (still opens from the notification)
        req.setDestinationInExternalFilesDir(context, Environment.DIRECTORY_DOWNLOADS, fileName)
      }
      headers.forEach { (k, v) -> req.addRequestHeader(k, v) }
      dm.enqueue(req).toDouble()
    }

    /** { status: pending | running | paused | successful | failed | missing, reason, httpError } */
    AsyncFunction("status") { id: Double ->
      dm.query(DownloadManager.Query().setFilterById(id.toLong())).use { c ->
        if (!c.moveToFirst()) return@AsyncFunction mapOf("status" to "missing", "reason" to 0)
        val status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS))
        val reason = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON))
        mapOf(
          "status" to when (status) {
            DownloadManager.STATUS_PENDING -> "pending"
            DownloadManager.STATUS_RUNNING -> "running"
            DownloadManager.STATUS_PAUSED -> "paused"
            DownloadManager.STATUS_SUCCESSFUL -> "successful"
            else -> "failed"
          },
          // For failed downloads, 400-599 is the server's HTTP status
          "reason" to reason,
        )
      }
    }

    /** Opens a finished download in the phone's PDF viewer. Returns false if nothing can open it. */
    AsyncFunction("open") { id: Double ->
      val uri = dm.getUriForDownloadedFile(id.toLong()) ?: return@AsyncFunction false
      val mime = dm.getMimeTypeForDownloadedFile(id.toLong()) ?: "application/pdf"
      val intent = Intent(Intent.ACTION_VIEW)
        .setDataAndType(uri, mime)
        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
      return@AsyncFunction try {
        context.startActivity(intent)
        true
      } catch (e: Exception) {
        false
      }
    }

    /** Removes a failed download so it doesn't linger in the Downloads list. */
    AsyncFunction("remove") { id: Double ->
      dm.remove(id.toLong())
    }
  }
}

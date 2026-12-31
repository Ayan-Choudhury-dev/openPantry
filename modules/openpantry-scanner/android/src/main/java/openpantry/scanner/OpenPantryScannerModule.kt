package openpantry.scanner

import android.content.Context
import android.view.View.MeasureSpec
import android.view.ViewGroup
import com.google.zxing.BarcodeFormat
import com.journeyapps.barcodescanner.BarcodeCallback
import com.journeyapps.barcodescanner.BarcodeResult
import com.journeyapps.barcodescanner.BarcodeView
import com.journeyapps.barcodescanner.DefaultDecoderFactory
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.types.OptimizedRecord
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * FOSS barcode scanner view.
 *
 * Uses ZXing Android Embedded (Apache-2.0) instead of Google ML Kit / Play
 * Services, so the app can be built and shipped on F-Droid. API stays close to
 * the subset of expo-camera's CameraView that the scan screen uses.
 */

@OptimizedRecord
class BarcodeScannedEvent(
  @Field val data: String,
  @Field val raw: String,
  @Field val type: String
) : Record

class OpenPantryScannerView(
  context: Context,
  appContext: AppContext
) : ExpoView(context, appContext) {
  private val onBarcodeScanned by EventDispatcher<BarcodeScannedEvent>(
    coalescingKey = { event -> (event.data.hashCode() % Short.MAX_VALUE).toShort() }
  )

  private val barcodeView = BarcodeView(context)
  private var attached = false
  private var active = false
  private var torchOn = false
  private var decoderFormats: List<BarcodeFormat> = emptyList()

  init {
    orientation = VERTICAL
    addView(
      barcodeView,
      ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT,
        ViewGroup.LayoutParams.MATCH_PARENT
      )
    )
    barcodeView.decodeContinuous(object : BarcodeCallback {
      override fun barcodeResult(result: BarcodeResult) {
        val text = result.text
        if (text.isNullOrEmpty()) return
        onBarcodeScanned(
          BarcodeScannedEvent(
            data = text,
            raw = text,
            type = mapType(result.barcodeFormat)
          )
        )
      }
    })
  }

  fun setTorch(enabled: Boolean) {
    if (torchOn == enabled) return
    torchOn = enabled
    barcodeView.setTorch(enabled)
  }

  fun setBarcodeTypes(types: List<String>) {
    val formats = types.mapNotNull { mapFormat(it) }
    if (formats.isEmpty()) return
    if (formats == decoderFormats) return
    decoderFormats = formats
    barcodeView.decoderFactory = DefaultDecoderFactory(formats)
    if (active) {
      barcodeView.pause()
      barcodeView.resume()
    }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    attached = true
    resume()
  }

  override fun onDetachedFromWindow() {
    pause()
    attached = false
    super.onDetachedFromWindow()
  }

  override fun onLayout(changed: Boolean, l: Int, t: Int, r: Int, b: Int) {
    super.onLayout(changed, l, t, r, b)
    val w = r - l
    val h = b - t
    if (w > 0 && h > 0) {
      barcodeView.measure(
        MeasureSpec.makeMeasureSpec(w, MeasureSpec.EXACTLY),
        MeasureSpec.makeMeasureSpec(h, MeasureSpec.EXACTLY)
      )
      barcodeView.layout(0, 0, w, h)
    }
  }

  fun resume() {
    if (!attached || active) return
    active = true
    barcodeView.resume()
    if (torchOn) barcodeView.setTorch(true)
  }

  fun pause() {
    if (!active) return
    active = false
    barcodeView.pause()
  }

  private fun mapFormat(type: String): BarcodeFormat? = when (type.lowercase()) {
    "ean13" -> BarcodeFormat.EAN_13
    "ean8" -> BarcodeFormat.EAN_8
    "upc_a" -> BarcodeFormat.UPC_A
    "upc_e" -> BarcodeFormat.UPC_E
    "code128" -> BarcodeFormat.CODE_128
    "code39" -> BarcodeFormat.CODE_39
    "itf14" -> BarcodeFormat.ITF
    "qr" -> BarcodeFormat.QR_CODE
    else -> null
  }

  private fun mapType(format: BarcodeFormat): String = when (format) {
    BarcodeFormat.EAN_13 -> "ean13"
    BarcodeFormat.EAN_8 -> "ean8"
    BarcodeFormat.UPC_A -> "upc_a"
    BarcodeFormat.UPC_E -> "upc_e"
    BarcodeFormat.CODE_128 -> "code128"
    BarcodeFormat.CODE_39 -> "code39"
    BarcodeFormat.ITF -> "itf14"
    BarcodeFormat.QR_CODE -> "qr"
    else -> format.name.lowercase()
  }
}

class OpenPantryScannerModule : Module() {
  private var activeView: OpenPantryScannerView? = null

  override fun definition() = ModuleDefinition {
    Name("OpenPantryScanner")

    View(OpenPantryScannerView::class) {
      Events("onBarcodeScanned")

      Prop("torch") { view, enabled: Boolean? ->
        view.setTorch(enabled ?: false)
      }

      Prop("barcodeTypes") { view, types: List<String>? ->
        view.setBarcodeTypes(types ?: emptyList())
      }

      OnViewDidUpdateProps { view ->
        activeView = view
      }

      OnViewDestroys { view ->
        if (activeView === view) activeView = null
        view.pause()
      }
    }

    OnActivityEntersBackground {
      activeView?.pause()
    }

    OnActivityEntersForeground {
      if (activeView?.isAttachedToWindow == true) {
        activeView?.resume()
      }
    }
  }
}

package ai.noxil.iroh

import android.content.Context

/** Call from Application.onCreate before any endpoint is bound. */
object NoxilIrohAndroid {
    init { System.loadLibrary("noxil_iroh_ffi") }

    fun install(context: Context) = installNative(context.applicationContext)

    @JvmStatic private external fun installNative(application: Context)
}

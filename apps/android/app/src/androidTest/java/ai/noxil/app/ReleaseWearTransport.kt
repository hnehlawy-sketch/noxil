package ai.noxil.app

import ai.noxil.app.wear.WearMessageSender
import ai.noxil.app.wear.WearPeerResolver
import ai.noxil.app.wear.WearProxyBridge
import ai.noxil.releasevalidation.LocalWearTransport
import ai.noxil.wear.shared.WearProtocol

internal fun attachReleaseWearTransport(app: NodeApp): LocalWearTransport {
  val bridge = app.wearProxyBridge
  val senderField = WearProxyBridge::class.java.getDeclaredField("sender").apply { isAccessible = true }
  val resolverField = WearProxyBridge::class.java.getDeclaredField("peerResolver").apply { isAccessible = true }
  val previousSender = senderField.get(bridge)
  val previousResolver = resolverField.get(bridge)
  val transport =
    LocalWearTransport(
      role = "phone",
      nodeId = "release-phone",
      peerNodeId = "release-wear",
      socketName = "noxil-release-phone",
      receive = { source, path, bytes ->
        check(path == WearProtocol.REQUEST_PATH)
        check(bridge.handleMessage(source, bytes)) { "Phone bridge did not deliver response" }
      },
      restore = {
        senderField.set(bridge, previousSender)
        resolverField.set(bridge, previousResolver)
      },
    )
  // Retain the process-owned bridge and its real NodeRuntime controller/event forwarding.
  senderField.set(bridge, WearMessageSender { target, path, bytes -> transport.send(target, path, bytes) })
  resolverField.set(bridge, WearPeerResolver { transport.reachablePeerNodeId()?.let(::setOf).orEmpty() })
  return transport.start()
}

package ai.noxil.app.protocol

import org.junit.Assert.assertTrue
import org.junit.Test

class NoxilProtocolConstantsTest {
  @Test
  fun generatedCapabilitiesAreUniqueProtocolIds() {
    val values = NoxilCapability.entries.map { it.rawValue }

    assertTrue(values.isNotEmpty())
    assertTrue(values.all { it.isNotBlank() && "." !in it })
    assertTrue(values.size == values.toSet().size)
  }

  @Test
  fun generatedCommandGroupsMatchTheirNamespaces() {
    val groups =
      listOf(
        NoxilCameraCommand.NamespacePrefix to NoxilCameraCommand.entries.map { it.rawValue },
        NoxilSmsCommand.NamespacePrefix to NoxilSmsCommand.entries.map { it.rawValue },
        NoxilTalkCommand.NamespacePrefix to NoxilTalkCommand.entries.map { it.rawValue },
        NoxilLocationCommand.NamespacePrefix to NoxilLocationCommand.entries.map { it.rawValue },
        NoxilDeviceCommand.NamespacePrefix to NoxilDeviceCommand.entries.map { it.rawValue },
        NoxilNotificationsCommand.NamespacePrefix to NoxilNotificationsCommand.entries.map { it.rawValue },
        NoxilSystemCommand.NamespacePrefix to NoxilSystemCommand.entries.map { it.rawValue },
        NoxilPhotosCommand.NamespacePrefix to NoxilPhotosCommand.entries.map { it.rawValue },
        NoxilContactsCommand.NamespacePrefix to NoxilContactsCommand.entries.map { it.rawValue },
        NoxilCalendarCommand.NamespacePrefix to NoxilCalendarCommand.entries.map { it.rawValue },
        NoxilMotionCommand.NamespacePrefix to NoxilMotionCommand.entries.map { it.rawValue },
        NoxilCallLogCommand.NamespacePrefix to NoxilCallLogCommand.entries.map { it.rawValue },
      )

    val commands = groups.flatMap { (prefix, values) -> values.onEach { assertTrue(it.startsWith(prefix)) } }
    assertTrue(commands.size == commands.toSet().size)
  }
}

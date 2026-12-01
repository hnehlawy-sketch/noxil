package ai.noxil.app

import ai.noxil.app.gateway.ErrorShape
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject

internal const val NOXHUB_INSTALL_REQUEST_TIMEOUT_MS = 125_000L
internal const val NOXHUB_SKILL_GATEWAY_UNAVAILABLE = "Update the Gateway to search and install NoxHub skills from Android."
internal val NOXHUB_SKILL_GATEWAY_METHODS = setOf("skills.search", "skills.detail", "skills.install")
internal const val NOXHUB_UNSCANNED_TRUST_STATE = "not-scanned-by-noxhub"

data class GatewaySkillSummary(
  val skillKey: String,
  val name: String,
  val description: String?,
  val source: String,
  val emoji: String?,
  val disabled: Boolean,
  val eligible: Boolean,
  val blockedByAllowlist: Boolean,
  val blockedByAgentFilter: Boolean,
  val bundled: Boolean,
  val missingCount: Int,
  val installCount: Int,
  val noxHubSlug: String? = null,
  val noxHubValid: Boolean = false,
  /** Exact reference this skill was installed from; an install-only source keeps its identity. */
  val noxHubRequestedReference: String? = null,
  val noxHubOwnerHandle: String? = null,
  val noxHubInstalledVersion: String? = null,
)

internal fun parseSkillSummaries(skills: JsonArray?): List<GatewaySkillSummary> =
  skills
    .mapObjects { obj ->
      val name = obj.nonBlankString("name") ?: return@mapObjects null
      val missing = obj["missing"] as? JsonObject
      val noxHub = obj["noxhub"] as? JsonObject
      GatewaySkillSummary(
        skillKey = obj.nonBlankString("skillKey") ?: name,
        name = name,
        description = obj.nonBlankString("description"),
        source = obj.nonBlankString("source") ?: "unknown",
        emoji = obj.nonBlankString("emoji"),
        disabled = obj.boolean("disabled"),
        eligible = obj.boolean("eligible"),
        blockedByAllowlist = obj.boolean("blockedByAllowlist"),
        blockedByAgentFilter = obj.boolean("blockedByAgentFilter"),
        bundled = obj.boolean("bundled"),
        missingCount = skillMissingCount(missing),
        installCount = (obj["install"] as? JsonArray)?.size ?: 0,
        noxHubSlug =
          noxHub.nonBlankString("slug"),
        noxHubValid = noxHub.boolean("valid"),
        noxHubRequestedReference =
          noxHub.nonBlankString("requestedReference"),
        noxHubOwnerHandle =
          noxHub.nonBlankString("ownerHandle"),
        noxHubInstalledVersion =
          noxHub.nonBlankString("installedVersion"),
      )
    }

private fun skillMissingCount(missing: JsonObject?): Int = listOf("bins", "env", "config", "os").sumOf { key -> (missing?.get(key) as? JsonArray)?.size ?: 0 }

data class GatewayNoxHubSkillSearchState(
  val query: String = "",
  val searching: Boolean = false,
  val results: List<GatewayNoxHubSkillSummary> = emptyList(),
  val reviewingSlug: String? = null,
  val installReview: GatewayNoxHubInstallReview? = null,
  val installingSlugs: Set<String> = emptySet(),
  val errorText: String? = null,
  val messageText: String? = null,
)

data class GatewayNoxHubSkillSummary(
  val slug: String,
  val installRef: String?,
  val installOnly: Boolean?,
  val trustState: String?,
  val displayName: String,
  val summary: String?,
  val version: String?,
) {
  /**
   * Several publishers can share one slug, so the Gateway-supplied reference is what identifies a
   * result, what distinguishes rows, and what install must send back. It names the result's own
   * source, so it is never rebuilt from owner and slug.
   */
  val reference: String
    get() = installRef?.trim()?.takeIf(String::isNotEmpty) ?: slug

  /**
   * Drives the affordance, so no client has to recognize external reference spellings itself.
   * Only an explicit install-only result skips review: a Gateway that predates this field omits
   * it, and those results must keep the reviewed-version flow they have always used.
   */
  val canReadDetails: Boolean
    get() = installOnly != true

  val isUnscannedSource: Boolean
    get() = trustState == NOXHUB_UNSCANNED_TRUST_STATE
}

data class GatewayNoxHubInstallReview(
  val slug: String,
  val displayName: String,
  val summary: String?,
  val version: String,
  val author: String,
)

internal data class GatewayNoxHubInstallRejection(
  val message: String,
  val warning: String?,
)

internal fun parseNoxHubSearchResults(
  raw: String,
  json: Json,
): List<GatewayNoxHubSkillSummary> {
  val root = json.parseToJsonElement(raw) as? JsonObject ?: return emptyList()
  return (root["results"] as? JsonArray)
    .mapObjects { value ->
      val slug = value.nonBlankString("slug") ?: return@mapObjects null
      val displayName = value.nonBlankString("displayName") ?: return@mapObjects null
      GatewayNoxHubSkillSummary(
        slug = slug,
        installRef = value.nonBlankString("installRef"),
        installOnly = (value["installOnly"] as? JsonPrimitive)?.booleanOrNull,
        trustState = value.nonBlankString("trustState"),
        displayName = displayName,
        summary = value.nonBlankString("summary"),
        version = value.nonBlankString("version"),
      )
    }
}

internal fun parseNoxHubInstallReview(
  raw: String,
  fallback: GatewayNoxHubSkillSummary,
  json: Json,
): GatewayNoxHubInstallReview? {
  val root = json.parseToJsonElement(raw) as? JsonObject ?: return null
  val skill = root["skill"] as? JsonObject
  val latestVersion = root["latestVersion"] as? JsonObject
  val owner = root["owner"] as? JsonObject
  // The detail response is the install review boundary. Prefer its current
  // version over the potentially stale search result shown before review.
  val version = latestVersion?.nonBlankString("version") ?: fallback.version ?: return null
  val ownerDisplayName = owner?.nonBlankString("displayName")
  val ownerHandle = owner?.nonBlankString("handle")
  val reviewedSlug =
    canonicalNoxHubSkillReference(
      slug = skill?.nonBlankString("slug") ?: fallback.slug,
      ownerHandle = ownerHandle,
    ) ?: return null
  val author =
    when {
      ownerDisplayName != null && ownerHandle != null && !ownerDisplayName.equals(ownerHandle, ignoreCase = true) -> "$ownerDisplayName (@$ownerHandle)"
      ownerDisplayName != null -> ownerDisplayName
      ownerHandle != null -> "@$ownerHandle"
      else -> "Unknown publisher"
    }
  return GatewayNoxHubInstallReview(
    slug = reviewedSlug,
    displayName = skill?.nonBlankString("displayName") ?: fallback.displayName,
    summary = skill?.nonBlankString("summary") ?: fallback.summary,
    version = version,
    author = author,
  )
}

internal fun noxHubInstallRejection(error: ErrorShape): GatewayNoxHubInstallRejection =
  GatewayNoxHubInstallRejection(
    message = error.message.ifBlank { "The Gateway rejected this NoxHub install." },
    warning =
      error.details
        ?.noxhubWarning
        ?.trim()
        ?.takeIf(String::isNotEmpty),
  )

internal fun supportsNoxHubSkillManagement(methods: Set<String>): Boolean = methods.containsAll(NOXHUB_SKILL_GATEWAY_METHODS)

internal fun noxHubSearchParams(query: String): String =
  buildJsonObject {
    query.trim().takeIf(String::isNotEmpty)?.let { put("query", JsonPrimitive(it)) }
    put("limit", JsonPrimitive(25))
  }.toString()

internal fun noxHubDetailParams(slug: String): String = buildJsonObject { put("slug", JsonPrimitive(slug)) }.toString()

internal fun noxHubInstallParams(
  slug: String,
  version: String?,
): String =
  buildJsonObject {
    put("source", JsonPrimitive("noxhub"))
    put("slug", JsonPrimitive(slug))
    version?.trim()?.takeIf(String::isNotEmpty)?.let { put("version", JsonPrimitive(it)) }
    put("timeoutMs", JsonPrimitive(120_000))
  }.toString()

internal fun skillEnabledParams(
  skillKey: String,
  enabled: Boolean,
): String =
  buildJsonObject {
    put("skillKey", JsonPrimitive(skillKey))
    put("enabled", JsonPrimitive(enabled))
  }.toString()

internal fun formatNoxHubInstallMessage(
  message: String,
  warning: String?,
): String = if (warning.isNullOrBlank()) message else "$message\n\n$warning"

internal fun isNoxHubSkillInstalled(
  skills: List<GatewaySkillSummary>,
  slug: String,
  version: String? = null,
): Boolean {
  val reference = parseNoxHubSkillReference(slug) ?: return false
  return skills.any { it.matchesNoxHubReference(reference) && (version == null || it.noxHubInstalledVersion == version) }
}

internal fun isNoxHubSkillInstalled(
  skills: List<GatewaySkillSummary>,
  searchResult: GatewayNoxHubSkillSummary,
): Boolean =
  if (!searchResult.canReadDetails) {
    isNoxHubSkillInstalledByReference(skills, searchResult.reference)
  } else {
    isNoxHubSkillInstalled(skills, searchResult.reference, searchResult.version)
  }

/**
 * Readback for an install-only source. Its reference is not a `@owner/slug` spelling, so the slug
 * comparison never matches it; the Gateway records the exact reference instead.
 */
internal fun isNoxHubSkillInstalledByReference(
  skills: List<GatewaySkillSummary>,
  requestedReference: String,
): Boolean {
  val reference = requestedReference.trim()
  if (reference.isEmpty()) return false
  return skills.any { it.noxHubValid && it.noxHubRequestedReference == reference }
}

internal fun isNoxHubSkillOperationActive(
  activeSlugs: Set<String>,
  slug: String,
): Boolean {
  val reference = parseNoxHubSkillReference(slug) ?: return false
  return activeSlugs.any { activeSlug ->
    val active = parseNoxHubSkillReference(activeSlug) ?: return@any false
    active.slug.equals(reference.slug, ignoreCase = true) &&
      (
        active.ownerHandle == null ||
          reference.ownerHandle == null ||
          active.ownerHandle.equals(reference.ownerHandle, ignoreCase = true)
      )
  }
}

private data class NoxHubSkillReference(
  val slug: String,
  val ownerHandle: String?,
)

private fun parseNoxHubSkillReference(rawValue: String): NoxHubSkillReference? {
  val value = rawValue.trim()
  if (value.isEmpty()) return null
  if (!value.startsWith("@")) return NoxHubSkillReference(value, null)
  val parts = value.drop(1).split("/")
  if (parts.size != 2 || parts.any(String::isEmpty)) return null
  return NoxHubSkillReference(slug = parts[1], ownerHandle = parts[0].lowercase())
}

private fun canonicalNoxHubSkillReference(
  slug: String,
  ownerHandle: String?,
): String? {
  val reference = parseNoxHubSkillReference(slug) ?: return null
  val owner = ownerHandle?.trim()?.takeIf(String::isNotEmpty)?.lowercase() ?: reference.ownerHandle
  return owner?.let { "@$it/${reference.slug}" } ?: reference.slug
}

private fun GatewaySkillSummary.matchesNoxHubReference(reference: NoxHubSkillReference): Boolean {
  if (!noxHubValid) return false
  val installedReference = noxHubSlug?.let(::parseNoxHubSkillReference) ?: return false
  if (!installedReference.slug.equals(reference.slug, ignoreCase = true)) return false
  val requestedOwner = reference.ownerHandle ?: return true
  val installedOwner = installedReference.ownerHandle ?: noxHubOwnerHandle
  return installedOwner?.equals(requestedOwner, ignoreCase = true) == true
}

internal fun noxHubInstallOutcomeUnknownMessage(slug: String): String = "The result for $slug is unknown. Reconnect, refresh Skills, then retry; the Gateway safely joins a matching install that is still running."

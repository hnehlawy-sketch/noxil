import Foundation
import NoxilKit
import XCTest
@testable import Noxil

final class CatalogInstallDeepLinkTests: XCTestCase {
    func testNoxHubLinkOpensTheMatchingCatalogPage() throws {
        let link = try XCTUnwrap(CatalogInstallDeepLink(url: XCTUnwrap(URL(
            string: "noxil://plugins/install?name=noxil-hello-world"))))
        XCTAssertEqual(link.packageName, "noxil-hello-world")
        XCTAssertEqual(link.dashboardPath, "/plugins/ch_b3BlbmNsYXctaGVsbG8td29ybGQ")
    }

    func testScopedPackageNameSurvivesURLSearchParamsEncoding() throws {
        let link = try XCTUnwrap(CatalogInstallDeepLink(url: XCTUnwrap(URL(
            string: "noxil://plugins/install?name=%40owner%2Fscoped-plugin"))))
        XCTAssertEqual(link.packageName, "@owner/scoped-plugin")
        XCTAssertEqual(link.dashboardPath, "/plugins/ch_QG93bmVyL3Njb3BlZC1wbHVnaW4")
    }

    func testSkillLinkOpensReviewForTheExactPublisher() throws {
        let link = try XCTUnwrap(CatalogInstallDeepLink(url: XCTUnwrap(URL(
            string: "noxil://skills/install?name=%40alice%2Fcalendar"))))
        XCTAssertEqual(link.packageName, "@alice/calendar")
        XCTAssertEqual(link.dashboardPath, "/skills")
        XCTAssertEqual(link.dashboardSearch, "?noxhub=%40alice%2Fcalendar")
    }

    func testTemplateLinkOpensTheMatchingPublishedPackageReview() throws {
        for (name, path) in [
            ("travel-planner", "/templates/packages/travel-planner"),
            ("%40maker%2Ftravel-planner", "/templates/packages/%40maker%2Ftravel-planner"),
        ] {
            let link = try XCTUnwrap(CatalogInstallDeepLink(url: XCTUnwrap(URL(
                string: "noxil://templates/install?name=\(name)"))))
            XCTAssertEqual(link.dashboardPath, path)
        }
    }

    func testReviewDestinationsPreserveTheTrustedGatewayAndBasePath() throws {
        let base = try XCTUnwrap(URL(string: "https://gateway.example.test/control/#token=fixture-token"))
        for (family, expected) in [
            ("plugins", "/control/plugins/ch_QGFsaWNlL2NhbGVuZGFy"),
            ("skills", "/control/skills?noxhub=%40alice%2Fcalendar"),
            ("templates", "/control/templates/packages/%40alice%2Fcalendar"),
        ] {
            let link = try XCTUnwrap(CatalogInstallDeepLink(url: XCTUnwrap(URL(
                string: "noxil://\(family)/install?name=%40alice%2Fcalendar"))))
            let destination = try XCTUnwrap(DashboardRouteMap.dashboardURL(
                byAppendingSameAppPath: link.dashboardPath, search: link.dashboardSearch, to: base))
            XCTAssertEqual(destination.absoluteString, "https://gateway.example.test\(expected)#token=fixture-token")
        }
    }

    func testExternalLinksCannotSupplyCommandsOrGatewayAuthority() throws {
        for family in ["plugins", "skills", "templates"] {
            for raw in [
                "noxil://plugins/install?name=hello&name=other",
                "noxil://plugins/install?name=hello&url=https://attacker.example/plugin.tgz",
                "noxil://plugins/install?name=hello&gateway=https://attacker.example",
                "noxil://user@plugins/install?name=hello",
                "noxil://plugins:443/install?name=hello",
                "noxil://plugins/install?name=hello#enable",
                "noxil://plugins/install?name=../../plugin",
                "noxil://plugins/install?name=https://attacker.example/plugin.tgz",
                "noxil://plugins/install?name=hello%0Acommand",
                "noxil://plugins/install?name=hello%0A",
                "noxil://plugins/install?name=",
                "https://plugins/install?name=hello",
                "noxil://plugins/install?name=" + String(repeating: "a", count: 215),
                "noxil://plugins/install?name=hello&action=install",
                "noxil://plugins/install/extra?name=hello",
            ] {
                let input = raw.replacingOccurrences(of: "plugins", with: family)
                XCTAssertNil(try CatalogInstallDeepLink(url: XCTUnwrap(URL(string: input))), input)
            }
        }
    }
}

import XCTest
@testable import NoxilChatUI

final class ChatComposerSlashQueryTests: XCTestCase {
    func testPanelCompletesTheNameBeingTyped() {
        XCTAssertEqual(NoxilChatComposer.slashQuery(forDraft: "/"), "")
        XCTAssertEqual(NoxilChatComposer.slashQuery(forDraft: "/emil"), "emil")
        XCTAssertEqual(NoxilChatComposer.slashQuery(forDraft: "  /emil_design_eng"), "emil_design_eng")
    }

    func testSpaceAfterTheNameClosesThePanel() {
        XCTAssertNil(NoxilChatComposer.slashQuery(forDraft: "/emil_design_eng "))
        XCTAssertNil(NoxilChatComposer.slashQuery(forDraft: "/release check this"))
        XCTAssertNil(NoxilChatComposer.slashQuery(forDraft: "/new\n"))
        XCTAssertNil(NoxilChatComposer.slashQuery(forDraft: "/ "))
    }

    func testSkillKeepsThePanelForItsArgument() {
        XCTAssertEqual(NoxilChatComposer.slashQuery(forDraft: "/skill"), "skill")
        XCTAssertEqual(NoxilChatComposer.slashQuery(forDraft: "/skill "), "skill ")
        XCTAssertEqual(NoxilChatComposer.slashQuery(forDraft: "/skill git"), "skill git")
        XCTAssertNil(NoxilChatComposer.slashQuery(forDraft: "/skill github "))
    }

    func testOtherTextHasNoPanel() {
        XCTAssertNil(NoxilChatComposer.slashQuery(forDraft: "hello /emil"))
        XCTAssertNil(NoxilChatComposer.slashQuery(forDraft: "//not a command"))
    }
}

import Foundation
import Testing
@testable import NoxilKit

struct HealthCommandsTests {
    @Test func `health summary periods use the node command wire values`() throws {
        #expect(NoxilHealthCommand.summary.rawValue == "health.summary")
        #expect(NoxilHealthSummaryPeriod.allCases.map(\.rawValue) == ["today"])

        let params = NoxilHealthSummaryParams(period: .today)
        let data = try JSONEncoder().encode(params)
        #expect(String(decoding: data, as: UTF8.self) == #"{"period":"today"}"#)
    }
}

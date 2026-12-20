import Foundation

/// Tracks which open popovers currently hold the Dynamic Island expanded, so
/// each popover takes and releases exactly one hold even if AppKit repeats a
/// show or close notification.
struct DynamicIslandPopoverHolds {
    private var open: Set<ObjectIdentifier> = []

    var isEmpty: Bool { open.isEmpty }

    /// Returns true when this popover newly takes a hold.
    mutating func begin(_ id: ObjectIdentifier) -> Bool {
        open.insert(id).inserted
    }

    /// Returns true when this popover held the island and now releases it.
    mutating func end(_ id: ObjectIdentifier) -> Bool {
        open.remove(id) != nil
    }
}

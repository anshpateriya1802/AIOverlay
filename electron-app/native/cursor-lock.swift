import ApplicationServices
import CoreGraphics
import CoreAudio
import Foundation

let stateLock = NSLock()
let outputLock = NSLock()
var cursorIsLocked = false
var eventTap: CFMachPort?
var keyCaptureEnabled = false

func isCursorLocked() -> Bool {
    stateLock.lock()
    defer { stateLock.unlock() }
    return cursorIsLocked
}

func setCursorLocked(_ locked: Bool) {
    stateLock.lock()
    cursorIsLocked = locked
    stateLock.unlock()
}

func emit(_ message: [String: Any]) {
    guard
        let data = try? JSONSerialization.data(withJSONObject: message),
        let line = String(data: data, encoding: .utf8)
    else {
        return
    }

    outputLock.lock()
    fputs(line + "\n", stdout)
    fflush(stdout)
    outputLock.unlock()
}

func setVolumeForAllOutputs(_ percent: Int) {
    let clamped = min(100, max(0, percent))
    let scalar = Float32(clamped) / 100.0

    var address = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyDevices,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var dataSize = UInt32(0)
    guard AudioObjectGetPropertyDataSize(
        AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &dataSize) == noErr,
        dataSize > 0 else {
        return
    }
    let count = Int(dataSize) / MemoryLayout<AudioDeviceID>.size
    var devices = [AudioDeviceID](repeating: 0, count: count)
    guard AudioObjectGetPropertyData(
        AudioObjectID(kAudioObjectSystemObject), &address, 0, nil, &dataSize, &devices) == noErr else {
        return
    }

    for device in devices {
        // Determine the device's name and whether it is an output-capable device.
        var nameAddress = AudioObjectPropertyAddress(
            mSelector: kAudioObjectPropertyName,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain
        )
        var name: CFString = "" as CFString
        var nameSize = UInt32(MemoryLayout<CFString>.size)
        if AudioObjectGetPropertyData(device, &nameAddress, 0, nil, &nameSize, &name) == noErr {
            let deviceName = (name as String).lowercased()
            // Skip virtual/loopback devices; our goal is physical output volume.
            if deviceName.contains("blackhole") || deviceName.contains("soundflower") {
                continue
            }
        }

        // Only touch devices that have output streams (safety).
        var streamAddress = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyStreams,
            mScope: kAudioObjectPropertyScopeOutput,
            mElement: kAudioObjectPropertyElementMain
        )
        var streamSize = UInt32(0)
        let hasOutput = AudioObjectGetPropertyDataSize(device, &streamAddress, 0, nil, &streamSize) == noErr && streamSize > 0
        guard hasOutput else { continue }

        var volAddress = AudioObjectPropertyAddress(
            mSelector: kAudioDevicePropertyVolumeScalar,
            mScope: kAudioObjectPropertyScopeOutput,
            mElement: kAudioObjectPropertyElementMain
        )
        var settable: DarwinBoolean = false
        guard AudioObjectIsPropertySettable(device, &volAddress, &settable) == noErr, settable.boolValue else {
            continue
        }
        var vol = scalar
        AudioObjectSetPropertyData(device, &volAddress, 0, nil, UInt32(MemoryLayout<Float32>.size), &vol)
    }

    emit(["type": "volume_set", "value": clamped])
}

func handleCommand(_ line: String) {
    guard
        let data = line.data(using: .utf8),
        let command = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
        let type = command["type"] as? String
    else {
        return
    }

    switch type {
    case "lock":
        setCursorLocked(true)
        emit(["type": "locked"])
    case "unlock":
        setCursorLocked(false)
        emit(["type": "unlocked"])
    case "capture_on":
        keyCaptureEnabled = true
        emit(["type": "capture_on"])
    case "capture_off":
        keyCaptureEnabled = false
        emit(["type": "capture_off"])
    case "volume_set":
        if let value = command["value"] as? Int {
            setVolumeForAllOutputs(value)
        }
    case "quit":
        setCursorLocked(false)
        if let eventTap {
            CGEvent.tapEnable(tap: eventTap, enable: false)
        }
        exit(0)
    default:
        break
    }
}

func eventButton(for type: CGEventType, buttonNumber: Int) -> String? {
    switch type {
    case .leftMouseDown, .leftMouseUp:
        return "left"
    case .rightMouseDown, .rightMouseUp:
        return "right"
    case .otherMouseDown, .otherMouseUp:
        switch buttonNumber {
        case 2: return "middle"
        case 3: return "back"
        case 4: return "forward"
        default: return "middle"
        }
    default:
        return nil
    }
}

func keyFlags(_ event: CGEvent) -> [String: Any] {
    let f = event.flags
    return [
        "cmd": f.contains(.maskCommand),
        "alt": f.contains(.maskAlternate),
        "shift": f.contains(.maskShift),
        "ctrl": f.contains(.maskControl),
    ]
}

func specialKeyName(_ code: Int) -> String? {
    switch code {
    case 36: return "Enter"
    case 48: return "Tab"
    case 51: return "Backspace"
    case 53: return "Escape"
    case 123: return "Left"
    case 124: return "Right"
    case 125: return "Down"
    case 126: return "Up"
    default: return nil
    }
}

guard AXIsProcessTrusted() else {
    emit([
        "type": "error",
        "message": "Cursor control needs Accessibility permission. Enable SilentGuide or the Swift helper in System Settings > Privacy & Security > Accessibility; some macOS versions also require Input Monitoring.",
    ])
    exit(2)
}

let eventTypes: [CGEventType] = [
    .mouseMoved,
    .leftMouseDragged,
    .rightMouseDragged,
    .otherMouseDragged,
    .leftMouseDown,
    .leftMouseUp,
    .rightMouseDown,
    .rightMouseUp,
    .otherMouseDown,
    .otherMouseUp,
    .scrollWheel,
    .keyDown,
    .keyUp,
]
let eventMask = eventTypes.reduce(CGEventMask(0)) {
    $0 | (CGEventMask(1) << CGEventMask($1.rawValue))
}

eventTap = CGEvent.tapCreate(
    tap: .cgSessionEventTap,
    place: .headInsertEventTap,
    options: .defaultTap,
    eventsOfInterest: eventMask,
    callback: { _, type, event, _ in
        if type == .tapDisabledByTimeout || type == .tapDisabledByUserInput {
            if let eventTap {
                CGEvent.tapEnable(tap: eventTap, enable: true)
            }
            return Unmanaged.passUnretained(event)
        }

        let isKeyEvent = type == .keyDown || type == .keyUp

        if isKeyEvent {
            let action = type == .keyDown ? "down" : "up"
            let code = Int(event.getIntegerValueField(.keyboardEventKeycode))
            let flags = keyFlags(event)

            if keyCaptureEnabled {
                var msg: [String: Any] = ["type": "key", "action": action, "keyCode": code]
                msg.merge(flags) { _, new in new }
                if type == .keyDown {
                    if code == 53 && isCursorLocked() {
                        setCursorLocked(false)
                        emit(["type": "escape"])
                    }
                    var len: CFIndex = 0
                    var buf = [UniChar](repeating: 0, count: 16)
                    event.keyboardGetUnicodeString(
                        maxStringLength: 16,
                        actualStringLength: &len,
                        unicodeString: &buf
                    )
                    if len > 0 {
                        msg["chars"] = String(utf16CodeUnits: buf, count: len)
                    }
                    if let special = specialKeyName(code) {
                        msg["special"] = special
                    }
                }
                emit(msg)
                return nil
            }

            var msg: [String: Any] = ["type": "key", "action": action, "keyCode": code]
            msg.merge(flags) { _, new in new }
            emit(msg)
            if type == .keyDown && code == 53 && isCursorLocked() {
                setCursorLocked(false)
                emit(["type": "escape"])
            }
            return Unmanaged.passUnretained(event)
        }

        // Report every mouse click globally so the app can disarm text capture the
        // moment the user clicks outside the overlay (e.g. back into their editor).
        let mouseDownTypes: [CGEventType] = [.leftMouseDown, .rightMouseDown, .otherMouseDown]
        if mouseDownTypes.contains(type) {
            let loc = event.location
            emit([
                "type": "global_mousedown",
                "x": Int(loc.x),
                "y": Int(loc.y),
            ])
        }

        guard isCursorLocked() else {
            return Unmanaged.passUnretained(event)
        }

        switch type {
        case .mouseMoved, .leftMouseDragged, .rightMouseDragged, .otherMouseDragged:
            emit([
                "type": "move",
                "dx": event.getIntegerValueField(.mouseEventDeltaX),
                "dy": event.getIntegerValueField(.mouseEventDeltaY),
            ])
            return nil
        case .leftMouseDown, .leftMouseUp, .rightMouseDown, .rightMouseUp, .otherMouseDown, .otherMouseUp:
            let buttonNumber = Int(event.getIntegerValueField(.mouseEventButtonNumber))
            emit([
                "type": "button",
                "button": eventButton(for: type, buttonNumber: buttonNumber) ?? "left",
                "action": type == .leftMouseDown || type == .rightMouseDown || type == .otherMouseDown
                    ? "down"
                    : "up",
                "clickCount": max(1, event.getIntegerValueField(.mouseEventClickState)),
            ])
            return nil
        case .scrollWheel:
            emit([
                "type": "scroll",
                "dx": event.getIntegerValueField(.scrollWheelEventDeltaAxis2),
                "dy": event.getIntegerValueField(.scrollWheelEventDeltaAxis1),
            ])
            return nil
        default:
            return Unmanaged.passUnretained(event)
        }
    },
    userInfo: nil
)

guard let eventTap else {
    emit([
        "type": "error",
        "message": "macOS did not allow the cursor event tap. Check Accessibility and Input Monitoring permissions.",
    ])
    exit(2)
}

guard let runLoopSource = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, eventTap, 0) else {
    emit([
        "type": "error",
        "message": "Could not create the macOS cursor event loop.",
    ])
    exit(2)
}

CFRunLoopAddSource(CFRunLoopGetMain(), runLoopSource, .commonModes)
CGEvent.tapEnable(tap: eventTap, enable: true)
emit(["type": "ready"])

DispatchQueue.global(qos: .userInitiated).async {
    while let line = readLine() {
        handleCommand(line)
    }
    setCursorLocked(false)
    CGEvent.tapEnable(tap: eventTap, enable: false)
    exit(0)
}

CFRunLoopRun()

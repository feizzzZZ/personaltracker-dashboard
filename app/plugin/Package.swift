// swift-tools-version: 5.9
import PackageDescription

// ชื่อแพ็กเกจต้องตรงกับที่ Capacitor CLI แปลงจากชื่อ npm (finance-os-native → FinanceOsNative)
let package = Package(
    name: "FinanceOsNative",
    platforms: [.iOS(.v15)],
    products: [
        .library(name: "FinanceOsNative", targets: ["FinanceNativePlugin"])
    ],
    dependencies: [
        .package(url: "https://github.com/ionic-team/capacitor-swift-pm.git", from: "8.0.0")
    ],
    targets: [
        .target(
            name: "FinanceNativePlugin",
            dependencies: [
                .product(name: "Capacitor", package: "capacitor-swift-pm"),
                .product(name: "Cordova", package: "capacitor-swift-pm")
            ],
            path: "ios/Sources/FinanceNativePlugin")
    ]
)

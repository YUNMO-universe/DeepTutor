plugins {
    id("com.android.application")
}

android {
    namespace = "com.yunmo.deeptutor"
    compileSdk = 34
    buildToolsVersion = "34.0.0"

    defaultConfig {
        applicationId = "com.yunmo.deeptutor"
        minSdk = 24
        targetSdk = 34
        versionCode = 10707
        versionName = "1.7.7"
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
            versionNameSuffix = "-debug"
        }
        release {
            isMinifyEnabled = false
            isShrinkResources = false
            // Sideload-ready release build: signed with the standard debug key.
            // Replace with your own keystore before publishing to an app store.
            signingConfig = signingConfigs.getByName("debug")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

// This client intentionally has no third-party dependencies: the whole UI is
// the system WebView plus a small native setup/error shell.

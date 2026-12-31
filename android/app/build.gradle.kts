plugins {
    id("com.android.application")
}

val twaHost = providers.gradleProperty("twaHost").get()

// Release signing comes from the environment; without it release builds are unsigned.
val keystoreFile = providers.environmentVariable("ANDROID_KEYSTORE_FILE").orNull

android {
    namespace = "se.ekorrhjulet.app"
    compileSdk = 36

    defaultConfig {
        // Permanent once published on Google Play. Also listed in assetlinks.json.
        applicationId = "se.ekorrhjulet.app"
        minSdk = 26
        targetSdk = 36
        versionCode = providers.gradleProperty("versionCode").orElse("1").get().toInt()
        versionName = "1.0.${versionCode}"

        manifestPlaceholders["twaHost"] = twaHost
        resValue("string", "launch_url", "https://$twaHost/")
        // Declares that the app trusts the site; assetlinks.json is the other direction.
        resValue(
            "string",
            "asset_statements",
            """[{ \"relation\": [\"delegate_permission/common.handle_all_urls\"], \"target\": { \"namespace\": \"web\", \"site\": \"https://$twaHost\" } }]""",
        )
    }

    buildFeatures {
        resValues = true
    }

    signingConfigs {
        if (keystoreFile != null) {
            create("release") {
                storeFile = file(keystoreFile)
                storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias = "ekorrhjulet"
                keyPassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.findByName("release")
        }
    }
}

dependencies {
    implementation("com.google.androidbrowserhelper:androidbrowserhelper:2.8.0")
}

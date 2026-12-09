plugins {
    id("com.android.application")
}

android {
    namespace = "us.quran.tarteel.watchhost"
    compileSdk = 36

    defaultConfig {
        applicationId = "us.quran.tarteel"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "0.1.0"
    }

    buildFeatures {
        buildConfig = true
    }

    buildTypes {
        debug {
            buildConfigField("String", "WEB_APP_URL", "\"http://localhost:3000/en\"")
            manifestPlaceholders["usesCleartextTraffic"] = "true"
        }
        release {
            buildConfigField("String", "WEB_APP_URL", "\"https://tarteel.quran.us.kg/en\"")
            manifestPlaceholders["usesCleartextTraffic"] = "false"
        }
    }

    sourceSets.getByName("main").res.srcDir("../brand/src/main/res")
}

dependencies {
    implementation("androidx.webkit:webkit:1.18.0")
    implementation("com.google.android.gms:play-services-wearable:20.0.1")
}

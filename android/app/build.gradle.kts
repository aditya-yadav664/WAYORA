plugins {
  alias(libs.plugins.android.application)
  alias(libs.plugins.compose.compiler)
  alias(libs.plugins.kotlin.serialization)
}

android {
  namespace = "com.wayora.app"
  compileSdk = 36

  defaultConfig {
    applicationId = "com.wayora.app"
    minSdk = 26
    targetSdk = 36
    versionCode = 15
    versionName = "1.2.3"
    ndk {
      // Ship arm64-v8a only (covers virtually all modern Android phones; saves ~25 MB uncompressed native libs)
      abiFilters += listOf("arm64-v8a")
    }
    buildConfigField(
      "String",
      "GOOGLE_WEB_CLIENT_ID",
      "\"627738596440-6jsc3h33d7fmk61apts6flrqt5nn685p.apps.googleusercontent.com\"",
    )
  }

  buildTypes {
    release {
      isMinifyEnabled = false
      proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
    }
  }

  compileOptions {
    sourceCompatibility = JavaVersion.VERSION_17
    targetCompatibility = JavaVersion.VERSION_17
  }

  androidResources {
    localeFilters += listOf("en", "hi")
  }

  packaging {
    resources {
      excludes += setOf(
        "/META-INF/{AL2.0,LGPL2.1}",
        "/META-INF/*.version",
        "/META-INF/DEPENDENCIES",
        "DebugProbesKt.bin",
      )
    }
  }

  buildFeatures {
    compose = true
    buildConfig = true
  }
}

dependencies {
  implementation("com.squareup.okhttp3:okhttp:4.12.0")
  implementation("org.maplibre.gl:android-sdk-vulkan-opengl:13.8.0")
  implementation(libs.androidx.core.ktx)
  implementation("androidx.credentials:credentials:1.3.0")
  implementation("androidx.credentials:credentials-play-services-auth:1.3.0")
  implementation("com.google.android.libraries.identity.googleid:googleid:1.1.1")
  implementation("com.google.android.gms:play-services-auth:21.3.0")
  val composeBom = platform(libs.androidx.compose.bom)
  implementation(composeBom)
  androidTestImplementation(composeBom)

  implementation(libs.androidx.lifecycle.runtime.ktx)
  implementation(libs.androidx.activity.compose)
  implementation(libs.androidx.lifecycle.runtime.compose)
  implementation(libs.androidx.lifecycle.viewmodel.compose)
  implementation(libs.androidx.compose.ui)
  implementation(libs.androidx.compose.ui.tooling.preview)
  implementation(libs.androidx.compose.material3)
  debugImplementation(libs.androidx.compose.ui.tooling)
  androidTestImplementation(libs.androidx.compose.ui.test.junit4)
  debugImplementation(libs.androidx.compose.ui.test.manifest)
  testImplementation(libs.junit)
  testImplementation(libs.kotlinx.coroutines.test)
  androidTestImplementation(libs.androidx.test.core)
  androidTestImplementation(libs.androidx.test.ext.junit)
  androidTestImplementation(libs.androidx.test.runner)
  androidTestImplementation(libs.androidx.test.espresso.core)

  implementation(libs.androidx.navigation3.ui)
  implementation(libs.androidx.navigation3.runtime)
  implementation(libs.androidx.lifecycle.viewmodel.navigation3)
  implementation(libs.androidx.camera.core)
  implementation(libs.androidx.camera.camera2)
  implementation(libs.androidx.camera.lifecycle)
  implementation(libs.androidx.camera.view)
  implementation(libs.mlkit.text.recognition)
  implementation(libs.guava.android)
  implementation(libs.litert)
}

val syncWayoraWeb by tasks.registering(Sync::class) {
  from(rootProject.projectDir.parentFile.resolve("dist")) {
    exclude("downloads/**")
  }
  into(layout.projectDirectory.dir("src/main/assets/www"))
}

tasks.named("preBuild").configure {
  dependsOn(syncWayoraWeb)
}

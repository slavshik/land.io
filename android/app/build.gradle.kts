import javax.inject.Inject

plugins {
    alias(libs.plugins.android.application)
}

android {
    namespace = "me.slavshik.paperio"
    compileSdk = 37

    defaultConfig {
        applicationId = "me.slavshik.paperio"
        // WebAssembly, module workers and WebGL 2 come from the system
        // WebView, which Play updates independently of the OS release.
        minSdk = 26
        targetSdk = 37
        versionCode = 1
        versionName = "1.0.0"
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation(libs.androidx.core)
    implementation(libs.androidx.webkit)
}

/**
 * Copies the Android web bundle (`make android-web` builds it into
 * `web/dist-android`) into the APK's assets under `game/`.
 */
abstract class SyncGameAssets : DefaultTask() {
    @get:InputDirectory
    @get:PathSensitive(PathSensitivity.RELATIVE)
    abstract val webBundle: DirectoryProperty

    @get:OutputDirectory
    abstract val outputDir: DirectoryProperty

    @get:Inject
    abstract val fs: FileSystemOperations

    @TaskAction
    fun sync() {
        val bundle = webBundle.get().asFile
        if (!bundle.resolve("index.html").isFile) {
            throw GradleException("No web bundle in $bundle. Run `make android-web` from the repository root first.")
        }
        fs.sync {
            from(bundle)
            into(outputDir.dir("game"))
        }
    }
}

val syncGameAssets = tasks.register<SyncGameAssets>("syncGameAssets") {
    webBundle = rootProject.layout.projectDirectory.dir("../web/dist-android")
}

androidComponents {
    onVariants { variant ->
        variant.sources.assets?.addGeneratedSourceDirectory(syncGameAssets, SyncGameAssets::outputDir)
    }
}

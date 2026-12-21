plugins {
    kotlin("jvm") version "2.5.0"
    application
}
repositories {
    exclusiveContent {
        forRepository { maven("https://jitpack.io") }
        filter { includeGroup("com.github.MetrolistGroup.innertubex") }
    }
    mavenCentral()
    maven("https://maven.aliyun.com/repository/public")
}
sourceSets.main { kotlin.srcDir("shared") }
application { mainClass.set("com.groove.music.data.ServerKt") }
dependencies {
    implementation("com.github.MetrolistGroup.innertubex:innertubex:v0.14.0") {
        exclude(group = "com.github.MetrolistGroup.quackjs")
    }
    implementation("io.ktor:ktor-client-okhttp:3.6.2")
    implementation("io.ktor:ktor-client-content-negotiation:3.6.2")
    implementation("io.ktor:ktor-serialization-kotlinx-json:3.6.2")
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")
}

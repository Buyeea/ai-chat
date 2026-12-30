# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# 应用内 Kotlin 桥接类经 Rust JNI 按类名与方法名反射调用，正式包保留全部成员
-keep class com.ais.app.SecretStore { *; }
-keep class com.ais.app.SafFs { *; }
-keep class com.ais.app.SystemBridge { *; }
-keep class com.ais.app.MainActivity { *; }

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile
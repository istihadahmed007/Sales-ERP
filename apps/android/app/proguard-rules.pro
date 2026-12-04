# Keep Kotlin Serialization serializers and Retrofit service interfaces intact
-keepattributes *Annotation*, InnerClasses
-dontnote kotlinx.serialization.AnnotationsKt

-keepclassmembers class kotlinx.serialization.json.** {
    *** Companion;
}
-keepclasseswithmembers class kotlinx.serialization.json.** {
    kotlinx.serialization.KSerializer serializer(...);
}
-keep,includedescriptorclasses class com.salesflow.erp.core.model.**$$serializer { *; }
-keepclassmembers class com.salesflow.erp.core.model.** {
    *** Companion;
}
-keepclasseswithmembers class com.salesflow.erp.core.model.** {
    kotlinx.serialization.KSerializer serializer(...);
}

# Preserve Retrofit interfaces & generic return types
-keepattributes Signature, Exceptions
-keep interface com.salesflow.erp.core.network.SalesFlowRetrofitApi { *; }

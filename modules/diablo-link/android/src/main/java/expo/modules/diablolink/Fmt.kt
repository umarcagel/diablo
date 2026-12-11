package expo.modules.diablolink

object Fmt {
  fun size(n: Long): String = when {
    n >= 1L shl 30 -> String.format("%.1f GB", n / 1073741824.0)
    n >= 1L shl 20 -> String.format("%.0f MB", n / 1048576.0)
    else -> String.format("%.0f KB", n / 1024.0)
  }
}

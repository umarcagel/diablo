package expo.modules.diabloreader

/** Cuts text into pieces of about 700 characters that end at sentence boundaries, so reading can resume close to where it stopped. */
object Chunker {
  private const val TARGET = 700
  private const val HARD_MAX = 1200

  fun clean(text: String): String =
    text.replace("\r", "\n")
      .replace(Regex("[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F]"), " ")
      .replace(Regex("[ \\t]+"), " ")
      .replace(Regex("\\n{3,}"), "\n\n")
      .trim()

  fun split(raw: String): List<String> {
    val out = ArrayList<String>()
    val text = clean(raw)
    if (text.isEmpty()) return out
    val sentenceEnd = Regex("(?<=[.!?…])\\s+")
    var cur = StringBuilder()
    fun flush() {
      val s = cur.toString().trim()
      if (s.isNotEmpty()) out.add(s)
      cur = StringBuilder()
    }
    for (para in text.split(Regex("\\n\\s*\\n"))) {
      // single line breaks inside a paragraph are usually PDF line wrapping
      val p = para.replace(Regex("\\s*\\n\\s*"), " ").trim()
      if (p.isEmpty()) continue
      for (sentence in p.split(sentenceEnd)) {
        var s = sentence.trim()
        while (s.length > HARD_MAX) {
          var cut = s.lastIndexOf(' ', HARD_MAX)
          if (cut < HARD_MAX / 2) cut = HARD_MAX
          if (cur.isNotEmpty()) flush()
          out.add(s.substring(0, cut).trim())
          s = s.substring(cut).trim()
        }
        if (s.isEmpty()) continue
        if (cur.isNotEmpty() && cur.length + s.length + 1 > TARGET) flush()
        if (cur.isNotEmpty()) cur.append(' ')
        cur.append(s)
      }
      // a paragraph break is a natural place to stop a piece
      if (cur.length > TARGET / 2) flush() else if (cur.isNotEmpty()) cur.append("\n")
    }
    flush()
    return out
  }
}

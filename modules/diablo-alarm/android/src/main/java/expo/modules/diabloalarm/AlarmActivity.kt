package expo.modules.diabloalarm

import android.app.Activity
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.view.WindowManager
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** The calm full-screen page shown over the lock screen while the alarm speaks. */
class AlarmActivity : Activity() {
  private val handler = Handler(Looper.getMainLooper())
  private lateinit var timeView: TextView
  private lateinit var labelView: TextView
  private lateinit var lineView: TextView

  private val tick = object : Runnable {
    override fun run() {
      if (!AlarmState.ringing) {
        finish()
        return
      }
      timeView.text = SimpleDateFormat("h:mm", Locale.getDefault()).format(Date())
      labelView.text = if (AlarmState.label.isNotEmpty()) AlarmState.label else "Diablo AI"
      lineView.text = if (AlarmState.line.isNotEmpty()) AlarmState.line else "Good morning…"
      handler.postDelayed(this, 500)
    }
  }

  @Suppress("DEPRECATION")
  override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    if (Build.VERSION.SDK_INT >= 27) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    } else {
      window.addFlags(
        WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED or WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON or WindowManager.LayoutParams.FLAG_DISMISS_KEYGUARD
      )
    }
    window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

    val dp = resources.displayMetrics.density
    fun px(v: Int) = (v * dp).toInt()

    val root = LinearLayout(this).apply {
      orientation = LinearLayout.VERTICAL
      gravity = Gravity.CENTER_HORIZONTAL
      setBackgroundColor(Color.parseColor("#14090B"))
      setPadding(px(28), px(64), px(28), px(40))
    }
    root.addView(TextView(this).apply {
      text = "DIABLO AI"
      setTextColor(Color.parseColor("#C94A55"))
      textSize = 13f
      letterSpacing = 0.2f
      typeface = Typeface.DEFAULT_BOLD
    })
    timeView = TextView(this).apply {
      setTextColor(Color.parseColor("#FBF1EE"))
      textSize = 72f
      typeface = Typeface.create("sans-serif-light", Typeface.NORMAL)
    }
    root.addView(timeView)
    labelView = TextView(this).apply {
      setTextColor(Color.parseColor("#D9B9BC"))
      textSize = 16f
    }
    root.addView(labelView)

    lineView = TextView(this).apply {
      setTextColor(Color.parseColor("#F3E3E1"))
      textSize = 21f
      setLineSpacing(0f, 1.25f)
      setPadding(px(22), px(22), px(22), px(22))
      background = GradientDrawable().apply {
        setColor(Color.parseColor("#22110F"))
        cornerRadius = 28 * dp
      }
    }
    val lineLp = LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f)
    lineLp.topMargin = px(36)
    lineLp.bottomMargin = px(28)
    root.addView(lineView, lineLp)

    fun button(text: String, fill: String, textColor: String, action: String): Button =
      Button(this).apply {
        this.text = text
        isAllCaps = false
        textSize = 17f
        setTextColor(Color.parseColor(textColor))
        background = GradientDrawable().apply {
          setColor(Color.parseColor(fill))
          cornerRadius = 22 * dp
        }
        setOnClickListener {
          startService(Intent(this@AlarmActivity, AlarmService::class.java).setAction(action))
          finish()
        }
      }

    val row = LinearLayout(this).apply { orientation = LinearLayout.HORIZONTAL }
    val lp = { LinearLayout.LayoutParams(0, px(58), 1f).apply { marginStart = px(6); marginEnd = px(6) } }
    if (AlarmState.snoozeLeft) row.addView(button("Snooze ${AlarmState.snoozeMinutes} min", "#3A2022", "#F3E3E1", AlarmService.ACTION_SNOOZE), lp())
    row.addView(button("I'm up", "#A31621", "#FFFFFF", AlarmService.ACTION_STOP), lp())
    root.addView(row, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))

    setContentView(root)
  }

  override fun onResume() {
    super.onResume()
    AlarmState.visible = true
    handler.post(tick)
  }

  override fun onPause() {
    AlarmState.visible = false
    handler.removeCallbacks(tick)
    super.onPause()
  }
}

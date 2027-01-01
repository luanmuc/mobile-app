package cn.toside.music.mobile;

import android.annotation.TargetApi;
import android.content.Intent;
import android.graphics.ImageDecoder;
import android.graphics.drawable.AnimatedImageDrawable;
import android.graphics.drawable.Drawable;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;

import com.reactnativenavigation.NavigationActivity;

import cn.toside.music.mobile.utils.UtilsModule;

// A11-027：这里原有 3 个未使用 import（ReactActivityDelegate / DefaultNewArchitectureEntryPoint /
// DefaultReactActivityDelegate）——类体为空，三者均无引用。已删除。
public class MainActivity extends NavigationActivity {
  private static final String TAG = "MainActivity";
  private Drawable splashAnim;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    // R164：Android 9+ 在系统启动窗口/静态启动图之后接上轻量动图（星光/光环/发丝微动），
    // 仅播放两轮后停在末帧，内容页绘制出来后自然覆盖；低版本保持 XML 静态启动图兜底。
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      Drawable anim = Api28Splash.create(this);
      if (anim != null) {
        getWindow().setBackgroundDrawable(anim);
        splashAnim = anim;
        Api28Splash.start(anim);
      }
    }
  }

  @Override
  protected void onDestroy() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && splashAnim != null) {
      Api28Splash.stop(splashAnim);
      splashAnim = null;
    }
    super.onDestroy();
  }

  @TargetApi(Build.VERSION_CODES.P)
  private static final class Api28Splash {
    static Drawable create(MainActivity activity) {
      try {
        ImageDecoder.Source source = ImageDecoder.createSource(
            activity.getResources(), R.raw.splash_background_anim);
        Drawable drawable = ImageDecoder.decodeDrawable(source);
        if (drawable instanceof AnimatedImageDrawable) {
          // 0 = 播放一次，1 = 末尾再循环一次（约 1.9s），避免启动完成后持续耗电
          ((AnimatedImageDrawable) drawable).setRepeatCount(1);
          return drawable;
        }
      } catch (Throwable e) {
        // 任何解码/资源异常都退回 XML 静态启动图，绝不阻塞启动流程
        Log.w(TAG, "animated splash unavailable, fallback to static", e);
      }
      return null;
    }

    static void start(Drawable drawable) {
      if (drawable instanceof AnimatedImageDrawable) {
        ((AnimatedImageDrawable) drawable).start();
      }
    }

    static void stop(Drawable drawable) {
      if (drawable instanceof AnimatedImageDrawable) {
        ((AnimatedImageDrawable) drawable).stop();
      }
    }
  }

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    super.onActivityResult(requestCode, resultCode, data);
    UtilsModule.handleQrScanActivityResult(requestCode, resultCode, data);
  }
}

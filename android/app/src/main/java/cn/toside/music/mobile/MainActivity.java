package cn.toside.music.mobile;

import android.content.Intent;

import com.reactnativenavigation.NavigationActivity;

import cn.toside.music.mobile.utils.UtilsModule;

// A11-027：这里原有 3 个未使用 import（ReactActivityDelegate / DefaultNewArchitectureEntryPoint /
// DefaultReactActivityDelegate）——类体为空，三者均无引用。已删除。
public class MainActivity extends NavigationActivity {

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    super.onActivityResult(requestCode, resultCode, data);
    UtilsModule.handleQrScanActivityResult(requestCode, resultCode, data);
  }
}

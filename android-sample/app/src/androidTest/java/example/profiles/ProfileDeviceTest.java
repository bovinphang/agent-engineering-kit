package example.profiles;

import android.test.ActivityInstrumentationTestCase2;
import android.widget.TextView;

@SuppressWarnings("deprecation")
public final class ProfileDeviceTest extends ActivityInstrumentationTestCase2<MainActivity> {
    public ProfileDeviceTest() {
        super(MainActivity.class);
    }

    public void testDisplayedResult() throws Throwable {
        MainActivity activity = getActivity();
        runTestOnUiThread(() -> {
            TextView result = activity.findViewById(R.id.result);
            assertEquals("5", result.getText().toString());
        });
    }
}

package example.profiles;

import android.widget.TextView;
import androidx.test.core.app.ActivityScenario;
import org.junit.Test;
import static org.junit.Assert.assertEquals;

public final class ProfileDeviceTest {
    @Test public void testDisplayedResult() {
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            scenario.onActivity(activity -> {
                TextView result = activity.findViewById(R.id.result);
                assertEquals("5", result.getText().toString());
            });
        }
    }
}

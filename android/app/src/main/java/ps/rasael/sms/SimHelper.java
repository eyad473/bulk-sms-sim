package ps.rasael.sms;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.Build;
import android.telephony.SmsManager;
import android.telephony.SubscriptionInfo;
import android.telephony.SubscriptionManager;

import androidx.core.content.ContextCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.List;

public final class SimHelper {
    private SimHelper() {}

    static boolean has(Context c, String p) { return ContextCompat.checkSelfPermission(c, p) == PackageManager.PERMISSION_GRANTED; }

    @SuppressLint({"MissingPermission", "HardwareIds"})
    public static JSONArray sims(Context c) {
        JSONArray arr = new JSONArray();
        if (!has(c, Manifest.permission.READ_PHONE_STATE)) return arr;
        try {
            SubscriptionManager sm = (SubscriptionManager) c.getSystemService(Context.TELEPHONY_SUBSCRIPTION_SERVICE);
            List<SubscriptionInfo> list = sm.getActiveSubscriptionInfoList();
            if (list == null) return arr;
            for (SubscriptionInfo si : list) {
                JSONObject o = new JSONObject();
                o.put("slot", si.getSimSlotIndex());
                o.put("subId", si.getSubscriptionId());
                o.put("carrier", String.valueOf(si.getCarrierName() != null ? si.getCarrierName() : ""));
                o.put("name", String.valueOf(si.getDisplayName() != null ? si.getDisplayName() : ""));
                String num = "";
                try {
                    if (Build.VERSION.SDK_INT >= 33 && has(c, Manifest.permission.READ_PHONE_NUMBERS)) num = sm.getPhoneNumber(si.getSubscriptionId());
                    else num = si.getNumber();
                } catch (Throwable ignored) {}
                o.put("number", num == null ? "" : num);
                arr.put(o);
            }
        } catch (Throwable ignored) {}
        return arr;
    }

    public static int slotOf(Context c, int subId) {
        try {
            JSONArray a = sims(c);
            for (int k = 0; k < a.length(); k++) if (a.getJSONObject(k).getInt("subId") == subId) return a.getJSONObject(k).getInt("slot");
        } catch (Exception ignored) {}
        return -1;
    }

    /** API 31+: createForSubscriptionId — ما دون ذلك: getSmsManagerForSubscriptionId */
    @SuppressWarnings("deprecation")
    public static SmsManager manager(Context c, int subId) {
        if (Build.VERSION.SDK_INT >= 31) {
            SmsManager base = c.getSystemService(SmsManager.class);
            return subId >= 0 ? base.createForSubscriptionId(subId) : base;
        }
        return subId >= 0 ? SmsManager.getSmsManagerForSubscriptionId(subId) : SmsManager.getDefault();
    }

    public static String errorName(int code) {
        switch (code) {
            case SmsManager.RESULT_ERROR_GENERIC_FAILURE: return "GENERIC_FAILURE";
            case SmsManager.RESULT_ERROR_RADIO_OFF: return "RADIO_OFF";
            case SmsManager.RESULT_ERROR_NULL_PDU: return "NULL_PDU";
            case SmsManager.RESULT_ERROR_NO_SERVICE: return "NO_SERVICE";
            case SmsManager.RESULT_ERROR_LIMIT_EXCEEDED: return "LIMIT_EXCEEDED";
            case 6: return "FDN_CHECK_FAILURE";
            case 7: return "SHORT_CODE_NOT_ALLOWED";
            case 8: return "SHORT_CODE_NEVER_ALLOWED";
            case 10: return "NETWORK_REJECT";
            case 11: return "INVALID_ARGUMENTS";
            case 32: return "NO_DEFAULT_SMS_APP";
            default: return "ERROR_" + code;
        }
    }

    public static String errorText(String name) {
        switch (name) {
            case "GENERIC_FAILURE": return "Generic failure";
            case "RADIO_OFF": return "Radio off";
            case "NULL_PDU": return "Null PDU";
            case "NO_SERVICE": return "No service";
            case "LIMIT_EXCEEDED": return "Limit exceeded";
            default: return name;
        }
    }
}

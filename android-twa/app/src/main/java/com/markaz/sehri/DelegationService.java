package com.markaz.sehri;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.widget.RemoteViews;

import androidx.annotation.ColorRes;
import androidx.annotation.DrawableRes;
import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.annotation.RequiresApi;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Custom Trusted Web Activity DelegationService for Markaz Sehri.
 * Intercepts delegated Chrome/Service Worker notifications for:
 *   - Recipients / Students: `sehri-student-dispatch-*`
 *   - Volunteer Riders:      `sehri-rider-dispatch-*`
 * Explicitly excludes Admin (`sehri-admin-*`).
 *
 * Renders a divided 3-segment live progress line:
 *   - Orange (#F97316): Preparing (Student) / Pickup (Rider)
 *   - Amber  (#F59E0B): Dispatch — Ready / On the Way
 *   - Green  (#10B981): Delivered
 */
public class DelegationService
        extends com.google.androidbrowserhelper.trusted.DelegationService {

    private static final String TAG = "SehriLiveNotifSvc";
    private static final String STUDENT_TAG_MARKER = "sehri-student-dispatch-";
    private static final String RIDER_TAG_MARKER = "sehri-rider-dispatch-";
    private static final String ADMIN_TAG_MARKER = "sehri-admin-";

    public static final String CHANNEL_ID_LIVE_DISPATCH = "sehri_live_dispatch_v1";
    private static final String CHANNEL_NAME_LIVE_DISPATCH = "Live Sehri & Rider Updates";
    private static final String CHANNEL_DESC_LIVE_DISPATCH =
            "Real-time Sehri delivery status and volunteer rider dispatch progress.";

    private static final String EXTRA_REQUEST_PROMOTED_ONGOING = "android.requestPromotedOngoing";
    private static final int MAX_STAGE_CACHE_ENTRIES = 64;
    private static final Map<String, String> LAST_STAGE_BY_KEY = new ConcurrentHashMap<>();
    private static final Pattern MULTI_STOP_PATTERN =
            Pattern.compile("\\b(\\d{1,3})\\s*/\\s*(\\d{1,3})\\s*(?:stops?|done|delivered)\\b", Pattern.CASE_INSENSITIVE);

    static final class DispatchStage {
        final String portal; // "student" | "rider"
        final String key;    // student: preparing|ready|taken|delivered; rider: available|active|delivered
        final int progress;  // 0..100 overall for Android 16 ProgressStyle
        final int segPreparing; // 0..100 Orange segment
        final int segDispatch;  // 0..100 Amber segment
        final int segDelivered; // 0..100 Green segment
        final boolean isActive;
        @DrawableRes final int iconRes;
        @DrawableRes final int badgeBgRes;
        @ColorRes final int accentColorRes;
        final String shortText;
        final String label1;
        final String label2;
        final String label3;

        DispatchStage(
                String portal,
                String key,
                int progress,
                int segPreparing,
                int segDispatch,
                int segDelivered,
                boolean isActive,
                @DrawableRes int iconRes,
                @DrawableRes int badgeBgRes,
                @ColorRes int accentColorRes,
                String shortText,
                String label1,
                String label2,
                String label3
        ) {
            this.portal = portal;
            this.key = key;
            this.progress = progress;
            this.segPreparing = segPreparing;
            this.segDispatch = segDispatch;
            this.segDelivered = segDelivered;
            this.isActive = isActive;
            this.iconRes = iconRes;
            this.badgeBgRes = badgeBgRes;
            this.accentColorRes = accentColorRes;
            this.shortText = shortText;
            this.label1 = label1;
            this.label2 = label2;
            this.label3 = label3;
        }
    }

    @Override
    public boolean onNotifyNotificationWithChannel(
            String platformTag,
            int platformId,
            Notification notification,
            String channelName
    ) {
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            return false;
        }

        // Explicitly block any Admin live notification from being shown or upgraded.
        if (platformTag != null && platformTag.contains(ADMIN_TAG_MARKER)) {
            return false;
        }

        boolean isStudent = platformTag != null && platformTag.contains(STUDENT_TAG_MARKER);
        boolean isRider = platformTag != null && platformTag.contains(RIDER_TAG_MARKER);

        if ((!isStudent && !isRider) || notification == null) {
            return delegateSafely(platformTag, platformId, notification, channelName);
        }

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) {
            return delegateSafely(platformTag, platformId, notification, channelName);
        }
        if (Build.VERSION.SDK_INT >= 24 && !nm.areNotificationsEnabled()) {
            return false;
        }

        try {
            ensureLiveDispatchChannel(nm);

            Bundle extras = notification.extras;
            String fallbackTitle = isRider ? "Rider Dispatch · Markaz Sehri" : "Sehri Status · Markaz Sehri";
            String fallbackBody = isRider ? "Tap to open volunteer rider dispatch" : "Tap to track today's Sehri delivery";
            String title = extractCharSequence(extras, Notification.EXTRA_TITLE, fallbackTitle);
            String body = extractCharSequence(extras, Notification.EXTRA_TEXT, fallbackBody);

            DispatchStage stage = isRider
                    ? detectRiderStage(title, body)
                    : detectStudentStage(title, body);

            String stateKey = platformTag + "|" + platformId;
            String previousStageKey = LAST_STAGE_BY_KEY.get(stateKey);
            boolean delegatedSilent = (notification.flags & Notification.FLAG_ONLY_ALERT_ONCE) != 0;
            boolean onlyAlertOnce = delegatedSilent || stage.key.equals(previousStageKey);

            if (!stage.isActive) {
                LAST_STAGE_BY_KEY.remove(stateKey);
            } else {
                if (LAST_STAGE_BY_KEY.size() >= MAX_STAGE_CACHE_ENTRIES) {
                    LAST_STAGE_BY_KEY.clear();
                }
                LAST_STAGE_BY_KEY.put(stateKey, stage.key);
            }

            PendingIntent contentIntent = notification.contentIntent != null
                    ? notification.contentIntent
                    : createFallbackPortalIntent(platformTag, isRider);
            PendingIntent deleteIntent = notification.deleteIntent;
            long whenTs = notification.when > 0 ? notification.when : System.currentTimeMillis();

            Notification customNotification;
            if (Build.VERSION.SDK_INT >= 36) {
                try {
                    customNotification = buildAndroid16SegmentedNotification(
                            title,
                            body,
                            stage,
                            onlyAlertOnce,
                            whenTs,
                            contentIntent,
                            deleteIntent,
                            notification.actions
                    );
                } catch (Throwable oemErr) {
                    Log.w(TAG, "Android 16 ProgressStyle failed; falling back to RemoteViews divided card.", oemErr);
                    customNotification = buildDividedCardNotification(
                            title,
                            body,
                            stage,
                            onlyAlertOnce,
                            whenTs,
                            contentIntent,
                            deleteIntent,
                            notification.actions
                    );
                }
            } else {
                customNotification = buildDividedCardNotification(
                        title,
                        body,
                        stage,
                        onlyAlertOnce,
                        whenTs,
                        contentIntent,
                        deleteIntent,
                        notification.actions
                );
            }

            postSystemNotification(nm, platformTag, platformId, customNotification);
            return true;
        } catch (Throwable err) {
            Log.w(TAG, "Failed to render custom Sehri live notification; falling back to TWA default.", err);
            return delegateSafely(platformTag, platformId, notification, channelName);
        }
    }

    @SuppressLint("MissingPermission")
    private boolean delegateSafely(
            String platformTag,
            int platformId,
            Notification notification,
            String channelName
    ) {
        try {
            return super.onNotifyNotificationWithChannel(platformTag, platformId, notification, channelName);
        } catch (SecurityException se) {
            Log.w(TAG, "Delegated notification rejected due to missing permission.", se);
            return false;
        }
    }

    @Override
    public void onCancelNotification(String platformTag, int platformId) {
        if (platformTag != null) {
            LAST_STAGE_BY_KEY.remove(platformTag + "|" + platformId);
        }
        super.onCancelNotification(platformTag, platformId);
    }

    @SuppressLint("MissingPermission")
    private void postSystemNotification(
            @NonNull NotificationManager nm,
            @NonNull String tag,
            int id,
            @NonNull Notification notification
    ) {
        nm.notify(tag, id, notification);
    }

    private void ensureLiveDispatchChannel(@NonNull NotificationManager nm) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationChannel existing = nm.getNotificationChannel(CHANNEL_ID_LIVE_DISPATCH);
        if (existing == null) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID_LIVE_DISPATCH,
                    CHANNEL_NAME_LIVE_DISPATCH,
                    NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription(CHANNEL_DESC_LIVE_DISPATCH);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            channel.enableVibration(true);
            channel.setVibrationPattern(new long[]{0, 220, 120, 220});
            nm.createNotificationChannel(channel);
        }
    }

    @RequiresApi(36)
    @NonNull
    private Notification buildAndroid16SegmentedNotification(
            @NonNull String title,
            @NonNull String body,
            @NonNull DispatchStage stage,
            boolean onlyAlertOnce,
            long whenTs,
            @Nullable PendingIntent contentIntent,
            @Nullable PendingIntent deleteIntent,
            @Nullable Notification.Action[] delegatedActions
    ) {
        int clampedProgress = Math.max(0, Math.min(100, stage.progress));
        int orangeColor = ContextCompat.getColor(this, R.color.sehri_notif_preparing);
        int amberColor = ContextCompat.getColor(this, R.color.sehri_notif_dispatch);
        int greenColor = ContextCompat.getColor(this, R.color.sehri_notif_delivered);
        int accentColor = ContextCompat.getColor(this, stage.accentColorRes);

        // 3 clearly divided color segments: Orange Preparing | Amber Dispatch | Green Delivered
        Notification.ProgressStyle progressStyle = new Notification.ProgressStyle()
                .setProgress(clampedProgress)
                .setStyledByProgress(true)
                .addProgressSegment(new Notification.ProgressStyle.Segment(33).setColor(orangeColor))
                .addProgressSegment(new Notification.ProgressStyle.Segment(34).setColor(amberColor))
                .addProgressSegment(new Notification.ProgressStyle.Segment(33).setColor(greenColor))
                .addProgressPoint(new Notification.ProgressStyle.Point(33).setColor(amberColor))
                .addProgressPoint(new Notification.ProgressStyle.Point(67).setColor(greenColor))
                .setProgressStartIcon(Icon.createWithResource(this, R.drawable.ic_notif_start))
                .setProgressEndIcon(Icon.createWithResource(this, R.drawable.ic_notif_end))
                .setProgressTrackerIcon(Icon.createWithResource(this, stage.iconRes));

        Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID_LIVE_DISPATCH)
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(progressStyle)
                .setOngoing(stage.isActive)
                .setAutoCancel(!stage.isActive)
                .setOnlyAlertOnce(onlyAlertOnce)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setCategory(Notification.CATEGORY_PROGRESS)
                .setColor(accentColor)
                .setWhen(whenTs)
                .setShowWhen(true);

        if (stage.shortText != null && !stage.shortText.isEmpty()) {
            builder.setShortCriticalText(stage.shortText);
        }
        if (stage.isActive) {
            Bundle extras = new Bundle();
            extras.putBoolean(EXTRA_REQUEST_PROMOTED_ONGOING, true);
            builder.addExtras(extras);
        }
        if (contentIntent != null) {
            builder.setContentIntent(contentIntent);
        }
        if (deleteIntent != null) {
            builder.setDeleteIntent(deleteIntent);
        }
        if (delegatedActions != null) {
            int maxActions = Math.min(delegatedActions.length, 3);
            for (int i = 0; i < maxActions; i++) {
                Notification.Action act = delegatedActions[i];
                if (act != null) {
                    builder.addAction(act);
                }
            }
        }
        return builder.build();
    }

    @NonNull
    private Notification buildDividedCardNotification(
            @NonNull String title,
            @NonNull String body,
            @NonNull DispatchStage stage,
            boolean onlyAlertOnce,
            long whenTs,
            @Nullable PendingIntent contentIntent,
            @Nullable PendingIntent deleteIntent,
            @Nullable Notification.Action[] delegatedActions
    ) {
        int orangeColor = ContextCompat.getColor(this, R.color.sehri_notif_preparing);
        int amberColor = ContextCompat.getColor(this, R.color.sehri_notif_dispatch);
        int greenColor = ContextCompat.getColor(this, R.color.sehri_notif_delivered);
        int mutedColor = ContextCompat.getColor(this, R.color.sehri_notif_label_muted);
        int accentColor = ContextCompat.getColor(this, stage.accentColorRes);

        RemoteViews cardViews = new RemoteViews(getPackageName(), R.layout.notification_live_sehri);
        cardViews.setTextViewText(R.id.tv_sehri_title, title);
        cardViews.setTextViewText(R.id.tv_sehri_subtitle, body);
        cardViews.setImageViewResource(R.id.iv_sehri_stage_icon, stage.iconRes);
        cardViews.setInt(R.id.iv_sehri_stage_icon, "setBackgroundResource", stage.badgeBgRes);

        // Divided 3-segment progress bars
        cardViews.setProgressBar(R.id.pb_seg_preparing, 100, Math.max(0, Math.min(100, stage.segPreparing)), false);
        cardViews.setProgressBar(R.id.pb_seg_dispatch, 100, Math.max(0, Math.min(100, stage.segDispatch)), false);
        cardViews.setProgressBar(R.id.pb_seg_delivered, 100, Math.max(0, Math.min(100, stage.segDelivered)), false);

        // Segment division labels
        cardViews.setTextViewText(R.id.tv_label_preparing, stage.label1);
        cardViews.setTextViewText(R.id.tv_label_dispatch, stage.label2);
        cardViews.setTextViewText(R.id.tv_label_delivered, stage.label3);

        cardViews.setTextColor(R.id.tv_label_preparing, stage.segPreparing > 0 ? orangeColor : mutedColor);
        cardViews.setTextColor(R.id.tv_label_dispatch, stage.segDispatch > 0 ? amberColor : mutedColor);
        cardViews.setTextColor(R.id.tv_label_delivered, stage.segDelivered > 0 ? greenColor : mutedColor);

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID_LIVE_DISPATCH)
                .setSmallIcon(R.drawable.ic_notification_icon)
                .setContentTitle(title)
                .setContentText(body)
                .setStyle(new NotificationCompat.DecoratedCustomViewStyle())
                .setCustomContentView(cardViews)
                .setCustomBigContentView(cardViews)
                .setOngoing(stage.isActive)
                .setAutoCancel(!stage.isActive)
                .setOnlyAlertOnce(onlyAlertOnce)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS)
                .setColor(accentColor)
                .setWhen(whenTs)
                .setShowWhen(true);

        if (contentIntent != null) {
            builder.setContentIntent(contentIntent);
        }
        if (deleteIntent != null) {
            builder.setDeleteIntent(deleteIntent);
        }
        if (delegatedActions != null) {
            int maxActions = Math.min(delegatedActions.length, 3);
            for (int i = 0; i < maxActions; i++) {
                Notification.Action act = delegatedActions[i];
                if (act != null && act.title != null && act.actionIntent != null) {
                    builder.addAction(0, act.title, act.actionIntent);
                }
            }
        }
        return builder.build();
    }

    @NonNull
    private PendingIntent createFallbackPortalIntent(@NonNull String platformTag, boolean isRider) {
        String url = isRider
                ? "https://sehri.foodbliz.in/rider?app=android"
                : "https://sehri.foodbliz.in/?app=android";

        Intent intent = new Intent(this, LauncherActivity.class);
        intent.setAction(Intent.ACTION_VIEW);
        intent.setData(Uri.parse(url));
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        return PendingIntent.getActivity(this, Math.abs(platformTag.hashCode()), intent, flags);
    }

    @NonNull
    private static String extractCharSequence(
            @Nullable Bundle extras,
            @NonNull String key,
            @NonNull String fallback
    ) {
        if (extras == null) return fallback;
        CharSequence val = extras.getCharSequence(key);
        if (val == null) return fallback;
        String str = val.toString().trim();
        return str.isEmpty() ? fallback : str;
    }

    @NonNull
    static DispatchStage detectStudentStage(@Nullable String rawTitle, @Nullable String rawBody) {
        String title = rawTitle == null ? "" : rawTitle;
        String body = rawBody == null ? "" : rawBody;
        String combined = (title + " " + body).toLowerCase(Locale.ROOT);

        if (combined.contains("delivered")) {
            return new DispatchStage(
                    "student",
                    "delivered",
                    100,
                    100, 100, 100,
                    false,
                    R.drawable.ic_stage_delivered,
                    R.drawable.bg_sehri_badge_delivered,
                    R.color.sehri_notif_delivered,
                    "Delivered",
                    "Preparing", "Dispatch", "Delivered"
            );
        }
        if (combined.contains("on the way") || combined.contains("picked up") || combined.contains("out for delivery")) {
            return new DispatchStage(
                    "student",
                    "taken",
                    64,
                    100, 90, 0,
                    true,
                    R.drawable.ic_stage_rider,
                    R.drawable.bg_sehri_badge_dispatch,
                    R.color.sehri_notif_dispatch,
                    "On Way",
                    "Preparing", "Dispatch", "Delivered"
            );
        }
        if (combined.contains("ready for pickup") || combined.contains("ready for rider") || combined.contains("ready to dispatch")) {
            return new DispatchStage(
                    "student",
                    "ready",
                    48,
                    100, 45, 0,
                    true,
                    R.drawable.ic_stage_ready,
                    R.drawable.bg_sehri_badge_dispatch,
                    R.color.sehri_notif_dispatch,
                    "Ready",
                    "Preparing", "Dispatch", "Delivered"
            );
        }
        return new DispatchStage(
                "student",
                "preparing",
                22,
                65, 0, 0,
                true,
                R.drawable.ic_stage_preparing,
                R.drawable.bg_sehri_badge_preparing,
                R.color.sehri_notif_preparing,
                "Preparing",
                "Preparing", "Dispatch", "Delivered"
        );
    }

    @NonNull
    static DispatchStage detectRiderStage(@Nullable String rawTitle, @Nullable String rawBody) {
        String title = rawTitle == null ? "" : rawTitle;
        String body = rawBody == null ? "" : rawBody;
        String combined = (title + " " + body).toLowerCase(Locale.ROOT);

        if (combined.contains("all deliveries completed")
                || (combined.contains("delivered today")
                && !combined.contains("on the way")
                && !combined.contains("ready for pickup"))) {
            return new DispatchStage(
                    "rider",
                    "delivered",
                    100,
                    100, 100, 100,
                    false,
                    R.drawable.ic_stage_delivered,
                    R.drawable.bg_sehri_badge_delivered,
                    R.color.sehri_notif_delivered,
                    "Done",
                    "Pickup", "On the Way", "Delivered"
            );
        }

        if (combined.contains("on the way")
                || combined.contains("active delivery")
                || combined.contains("active deliveries")
                || combined.contains("delivering")) {
            int segDispatch = 65;
            int totalProgress = 56;
            String shortLabel = "Delivering";
            Matcher m = MULTI_STOP_PATTERN.matcher(combined);
            if (m.find()) {
                try {
                    int done = Integer.parseInt(m.group(1));
                    int total = Integer.parseInt(m.group(2));
                    if (total > 0 && done >= 0 && done <= total) {
                        double ratio = (double) done / (double) total;
                        segDispatch = Math.max(35, Math.min(95, 35 + (int) Math.round(ratio * 60.0)));
                        totalProgress = Math.max(42, Math.min(65, 42 + (int) Math.round(ratio * 22.0)));
                        shortLabel = done + "/" + total;
                    }
                } catch (NumberFormatException ignored) {
                }
            }
            return new DispatchStage(
                    "rider",
                    "active",
                    totalProgress,
                    100, segDispatch, 0,
                    true,
                    R.drawable.ic_stage_rider,
                    R.drawable.bg_sehri_badge_dispatch,
                    R.color.sehri_notif_dispatch,
                    shortLabel,
                    "Pickup", "On the Way", "Delivered"
            );
        }

        return new DispatchStage(
                "rider",
                "available",
                30,
                100, 0, 0,
                true,
                R.drawable.ic_stage_ready,
                R.drawable.bg_sehri_badge_preparing,
                R.color.sehri_notif_preparing,
                "Pickup",
                "Pickup", "On the Way", "Delivered"
        );
    }
}

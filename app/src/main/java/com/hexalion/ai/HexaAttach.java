package com.hexalion.ai;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.pdf.PdfRenderer;
import android.os.ParcelFileDescriptor;
import android.util.Base64;

import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.text.Text;
import com.google.mlkit.vision.text.TextRecognition;
import com.google.mlkit.vision.text.TextRecognizer;
import com.google.mlkit.vision.text.latin.TextRecognizerOptions;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.concurrent.TimeUnit;

final class HexaAttach {
    private static final int MAX_CHARS = 3500;

    private HexaAttach() {}

    static String extract(Context context, String name, String mime, String base64) {
        JSONObject out = new JSONObject();
        try {
            byte[] bytes = Base64.decode(base64 == null ? "" : base64, Base64.DEFAULT);
            if (bytes.length == 0) return fail(out, "Le fichier est vide.");
            if (bytes.length > 8_000_000) return fail(out, "Le fichier dépasse 8 Mo.");
            String kind = mime == null ? "" : mime.toLowerCase();
            String lower = name == null ? "" : name.toLowerCase();
            String text;
            String note;
            if (kind.contains("pdf") || lower.endsWith(".pdf")) {
                text = readPdf(context, bytes);
                note = text.isEmpty()
                        ? "Je n'ai pas trouvé de texte lisible dans ce PDF."
                        : "Texte extrait du PDF, éventuellement par lecture optique.";
            } else if (kind.startsWith("image/") || lower.matches(".*\\.(png|jpe?g|webp|gif)$")) {
                text = ocr(BitmapFactory.decodeByteArray(bytes, 0, bytes.length));
                note = text.isEmpty()
                        ? "Je ne vois pas l'image elle-même. Je peux seulement lire le texte qu'elle contient, et je n'en ai pas trouvé."
                        : "Je ne vois pas l'image elle-même. Voici seulement le texte lu dedans.";
            } else {
                text = new String(bytes, java.nio.charset.StandardCharsets.UTF_8);
                note = "Contenu du fichier texte.";
            }
            if (text.length() > MAX_CHARS) text = text.substring(0, MAX_CHARS) + "…";
            out.put("ok", true);
            out.put("text", text);
            out.put("note", note);
            return out.toString();
        } catch (Throwable t) {
            return fail(out, "Impossible de lire ce fichier.");
        }
    }

    private static String readPdf(Context context, byte[] bytes) throws Exception {
        File tmp = File.createTempFile("hexa", ".pdf", context.getCacheDir());
        FileOutputStream out = new FileOutputStream(tmp);
        out.write(bytes);
        out.close();
        StringBuilder text = new StringBuilder();
        ParcelFileDescriptor pfd = ParcelFileDescriptor.open(tmp, ParcelFileDescriptor.MODE_READ_ONLY);
        PdfRenderer renderer = new PdfRenderer(pfd);
        try {
            int pages = Math.min(4, renderer.getPageCount());
            for (int i = 0; i < pages; i++) {
                PdfRenderer.Page page = renderer.openPage(i);
                int w = Math.min(1400, Math.max(1, page.getWidth() * 2));
                int h = Math.max(1, page.getHeight() * w / Math.max(1, page.getWidth()));
                Bitmap bitmap = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888);
                bitmap.eraseColor(0xFFFFFFFF);
                page.render(bitmap, null, null, PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY);
                page.close();
                String piece = ocr(bitmap);
                bitmap.recycle();
                if (!piece.isEmpty()) {
                    if (text.length() > 0) text.append("\n");
                    text.append(piece);
                }
            }
        } finally {
            renderer.close();
            pfd.close();
            tmp.delete();
        }
        return text.toString().trim();
    }

    private static String ocr(Bitmap bitmap) throws Exception {
        if (bitmap == null) return "";
        TextRecognizer recognizer = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS);
        try {
            Text result = Tasks.await(recognizer.process(InputImage.fromBitmap(bitmap, 0)), 25, TimeUnit.SECONDS);
            return result == null || result.getText() == null ? "" : result.getText().trim();
        } finally {
            recognizer.close();
        }
    }

    private static String fail(JSONObject out, String message) {
        try {
            out.put("ok", false);
            out.put("error", message);
            out.put("text", "");
        } catch (Exception ignored) {
        }
        return out.toString();
    }
}

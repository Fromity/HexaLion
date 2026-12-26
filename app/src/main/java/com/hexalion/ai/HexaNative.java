package com.hexalion.ai;

import android.util.Log;
import android.webkit.JavascriptInterface;

import net.ladenthin.llama.LlamaModel;
import net.ladenthin.llama.parameters.InferenceParameters;
import net.ladenthin.llama.parameters.ModelParameters;

import java.io.File;

public class HexaNative {
    private static final String TAG = "HexaNative";
    private LlamaModel model;
    private String modelPath;
    private boolean ready = false;

    public static final String DEFAULT_MODEL_URL = 
        "https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/main/Qwen2.5-7B-Instruct-Q4_K_M.gguf";
    public static final String DEFAULT_MODEL_NAME = "hexa1-qwen2.5-7b-q4.gguf";

    @JavascriptInterface
    public String getDefaultModelUrl() {
        return DEFAULT_MODEL_URL;
    }

    @JavascriptInterface
    public String getDefaultModelName() {
        return DEFAULT_MODEL_NAME;
    }

    public boolean isReady() {
        return ready && model != null;
    }

    public String getModelPath() {
        return modelPath;
    }

    public boolean loadModel(String path) {
        try {
            File f = new File(path);
            if (!f.exists()) {
                Log.e(TAG, "Model file not found: " + path);
                return false;
            }
            ModelParameters params = new ModelParameters().setModel(path);
            model = new LlamaModel(params);
            modelPath = path;
            ready = true;
            Log.i(TAG, "Model loaded: " + path);
            return true;
        } catch (Throwable t) {
            Log.e(TAG, "Failed to load model", t);
            ready = false;
            model = null;
            return false;
        }
    }

    @JavascriptInterface
    public boolean load(String path) {
        return loadModel(path);
    }

    @JavascriptInterface
    public boolean ready() {
        return isReady();
    }

    @JavascriptInterface
    public String generate(String prompt) {
        if (!ready || model == null) {
            return "[Hexa 1] Modèle non chargé.";
        }
        try {
            String result = model.complete(
                    new InferenceParameters(prompt)
            );
            return result != null ? result : "";
        } catch (Throwable t) {
            Log.e(TAG, "Inference failed", t);
            return "[Erreur inference] " + t.getMessage();
        }
    }

    public void unload() {
        try {
            if (model != null) {
                model.close();
            }
        } catch (Throwable ignored) {}
        model = null;
        ready = false;
    }
}

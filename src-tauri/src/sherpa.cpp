#include <windows.h>
#include <commctrl.h>
#include <sherpa-onnx/c-api/c-api.h>
#include <cstring>

// The badge and its palette are owned by Omni's UI thread.
static HWND badge = nullptr;
static COLORREF background = RGB(10, 26, 15);
static COLORREF ink = RGB(239, 245, 237);
static COLORREF accent = RGB(83, 221, 72);

extern "C" void omni_indicator_theme(unsigned base, unsigned text, unsigned highlight) {
    auto color = [](unsigned rgb) { return RGB(rgb >> 16, rgb >> 8, rgb); };
    background = color(base);
    ink = color(text);
    accent = color(highlight);
    if (badge) InvalidateRect(badge, nullptr, FALSE);
}

static LRESULT CALLBACK paintBadge(HWND window, UINT msg, WPARAM wp, LPARAM lp,
                                   UINT_PTR, DWORD_PTR) {
    if (msg == WM_ERASEBKGND) return 1;
    if (msg != WM_PAINT) return DefSubclassProc(window, msg, wp, lp);

    PAINTSTRUCT paint{};
    HDC dc = BeginPaint(window, &paint);
    RECT bounds{};
    GetClientRect(window, &bounds);
    wchar_t text[256]{};
    GetWindowTextW(window, text, ARRAYSIZE(text));
    const int saved = SaveDC(dc);
    SelectObject(dc, GetStockObject(DC_BRUSH));
    SelectObject(dc, GetStockObject(NULL_PEN));
    SetDCBrushColor(dc, accent);
    FillRect(dc, &bounds, static_cast<HBRUSH>(GetStockObject(DC_BRUSH)));
    SetDCBrushColor(dc, background);
    RoundRect(dc, 1, 1, bounds.right, bounds.bottom, 14, 14);

    HFONT font = CreateFontW(-13, 0, 0, 0, FW_MEDIUM, FALSE, FALSE, FALSE, DEFAULT_CHARSET,
        OUT_DEFAULT_PRECIS, CLIP_DEFAULT_PRECIS, CLEARTYPE_QUALITY, DEFAULT_PITCH, L"Segoe UI");
    if (font) SelectObject(dc, font);
    SIZE size{};
    GetTextExtentPoint32W(dc, text, lstrlenW(text), &size);
    const int left = max(10, (bounds.right - size.cx - 14) / 2);
    SetDCBrushColor(dc, accent);
    Ellipse(dc, left, 12, left + 7, 19);
    SetTextColor(dc, ink);
    SetBkMode(dc, TRANSPARENT);
    bounds.left = left + 14;
    bounds.right -= 8;
    DrawTextW(dc, text, -1, &bounds, DT_SINGLELINE | DT_VCENTER | DT_NOPREFIX | DT_END_ELLIPSIS);
    RestoreDC(dc, saved);
    if (font) DeleteObject(font);
    EndPaint(window, &paint);
    return 0;
}

// The indicator must never take focus from the target.
extern "C" bool omni_indicator(const wchar_t* text) {
    if (!*text) {
        if (badge) ShowWindow(badge, SW_HIDE);
        return true;
    }
    if (!badge) {
        badge = CreateWindowExW(WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW | WS_EX_TRANSPARENT,
            L"STATIC", L"", WS_POPUP | SS_CENTER | SS_CENTERIMAGE | SS_NOPREFIX,
            0, 0, 0, 0, nullptr, nullptr, GetModuleHandleW(nullptr), nullptr);
        if (!badge) return false;
        if (!SetWindowSubclass(badge, paintBadge, 1, 0)) {
            DestroyWindow(badge);
            badge = nullptr;
            return false;
        }
    }
    MONITORINFO monitor{sizeof(MONITORINFO)};
    if (!GetMonitorInfoW(MonitorFromWindow(GetForegroundWindow(), MONITOR_DEFAULTTONEAREST), &monitor))
        return false;
    const auto& r = monitor.rcWork;
    int width = lstrlenW(text) > 16 ? 260 : 130;
    HRGN corners = CreateRoundRectRgn(0, 0, width + 1, 31, 16, 16);
    if (!corners) return false;
    if (!SetWindowRgn(badge, corners, TRUE)) {
        DeleteObject(corners);
        return false;
    }
    return SetWindowTextW(badge, text) && SetWindowPos(badge, HWND_TOPMOST,
        (r.left + r.right - width) / 2, r.bottom - 64, width, 30,
        SWP_NOACTIVATE | SWP_SHOWWINDOW);
}

// Bind against the installed header, but don't require the DLL until speech is enabled.
struct Sherpa {
    HMODULE dll;
    decltype(&SherpaOnnxCreateOfflineRecognizer) create;
    decltype(&SherpaOnnxDestroyOfflineRecognizer) destroy;
    decltype(&SherpaOnnxCreateOfflineStream) stream;
    decltype(&SherpaOnnxDestroyOfflineStream) release;
    decltype(&SherpaOnnxAcceptWaveformOffline) accept;
    decltype(&SherpaOnnxDecodeOfflineStream) decode;
    decltype(&SherpaOnnxGetOfflineStreamResult) result;
    decltype(&SherpaOnnxDestroyOfflineRecognizerResult) free_result;
};

static Sherpa api{};

extern "C" bool omni_load(const wchar_t* path) {
    if (api.dll) return true;
    HMODULE dll = LoadLibraryExW(path, nullptr,
        LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!dll) return false;
    Sherpa loaded{};
#define RESOLVE(field, name) \
    loaded.field = reinterpret_cast<decltype(loaded.field)>(GetProcAddress(dll, #name)); \
    if (!loaded.field) { FreeLibrary(dll); return false; }
    RESOLVE(create, SherpaOnnxCreateOfflineRecognizer)
    RESOLVE(destroy, SherpaOnnxDestroyOfflineRecognizer)
    RESOLVE(stream, SherpaOnnxCreateOfflineStream)
    RESOLVE(release, SherpaOnnxDestroyOfflineStream)
    RESOLVE(accept, SherpaOnnxAcceptWaveformOffline)
    RESOLVE(decode, SherpaOnnxDecodeOfflineStream)
    RESOLVE(result, SherpaOnnxGetOfflineStreamResult)
    RESOLVE(free_result, SherpaOnnxDestroyOfflineRecognizerResult)
#undef RESOLVE
    loaded.dll = dll;
    api = loaded;
    return true;
}

extern "C" const SherpaOnnxOfflineRecognizer* omni_create(
    const char* encoder, const char* decoder, const char* joiner, const char* tokens) {
    SherpaOnnxOfflineRecognizerConfig config{};
    config.feat_config.sample_rate = 16000;
    config.feat_config.feature_dim = 80;
    auto& model = config.model_config;
    model.transducer.encoder = encoder;
    model.transducer.decoder = decoder;
    model.transducer.joiner = joiner;
    model.tokens = tokens;
    model.num_threads = 4;
    model.provider = "cpu";
    model.model_type = "nemo_transducer";
    config.decoding_method = "greedy_search";
    config.max_active_paths = 4;
    return api.create(&config);
}

extern "C" void omni_destroy(const SherpaOnnxOfflineRecognizer* model) {
    api.destroy(model);
}

extern "C" bool omni_decode(const SherpaOnnxOfflineRecognizer* model,
    int rate, const float* samples, int count, char* text, size_t capacity) {
    auto stream = api.stream(model);
    if (!stream) return false;
    api.accept(stream, rate, samples, count);
    api.decode(model, stream);
    auto result = api.result(stream);
    bool ok = result && result->text && std::strlen(result->text) < capacity;
    if (ok) std::memcpy(text, result->text, std::strlen(result->text) + 1);
    if (result) api.free_result(result);
    api.release(stream);
    return ok;
}

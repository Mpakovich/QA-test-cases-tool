import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig(function (_a) {
    var mode = _a.mode;
    return ({
        base: mode === "pages" ? "/QA-test-cases-tool/" : "/",
        plugins: [react()],
        server: {
            headers: {
                "Cache-Control": "no-store"
            },
            proxy: {
                "/api": {
                    target: "http://api:3001",
                    changeOrigin: true
                }
            }
        }
    });
});

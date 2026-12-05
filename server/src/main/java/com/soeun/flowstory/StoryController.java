package com.soeun.flowstory;

import com.fasterxml.jackson.databind.JsonNode;
import jakarta.validation.Valid;
import java.io.IOException;
import java.util.Map;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api")
public class StoryController {
    private final StoryService service;
    public StoryController(StoryService service) { this.service = service; }

    @GetMapping("/health")
    public Map<String, String> health() { return Map.of("status", "UP"); }

    @PostMapping("/tasks")
    @ResponseStatus(HttpStatus.ACCEPTED)
    public StoryService.TaskStatus submit(@Valid @RequestBody TaskRequest request) {
        return service.submit(request);
    }

    @GetMapping("/tasks/latest")
    public Object latestTask() {
        var status = service.latestStatus();
        return status == null ? Map.of("state", "IDLE", "message", "Codex 작업을 기다리고 있어요.") : status;
    }

    @PostMapping("/activity")
    public StoryService.ActivityStatus activity(@Valid @RequestBody ActivityUpdate update) {
        return service.recordActivity(update);
    }

    @GetMapping("/activity/latest")
    public Object latestActivity() {
        var activity = service.latestActivity();
        return activity == null ? Map.of("state", "IDLE", "message", "Codex 작업을 기다리고 있어요.") : activity;
    }

    @GetMapping("/tasks/{id}")
    public StoryService.TaskStatus task(@PathVariable String id) { return service.status(id); }

    @GetMapping("/stories/latest")
    public JsonNode story() throws IOException { return service.latestStory(); }
}

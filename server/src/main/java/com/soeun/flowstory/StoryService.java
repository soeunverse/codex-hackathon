package com.soeun.flowstory;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.annotation.PreDestroy;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class StoryService {
    public record TaskStatus(String id, String state, String message, Instant updatedAt) {}
    public record ActivityStatus(String state, String message, int changedCount, Instant updatedAt) {}
    private final ObjectMapper mapper;
    private final Path directory;
    private final Path generator;
    private final String nodeCommand;
    private final Map<String, TaskStatus> tasks = new ConcurrentHashMap<>();
    private final Map<String, String> requestIds = new ConcurrentHashMap<>();
    private final ThreadPoolExecutor executor = new ThreadPoolExecutor(
            1, 1, 0, TimeUnit.SECONDS, new ArrayBlockingQueue<>(8));
    private volatile TaskStatus latestTask;
    private volatile ActivityStatus latestActivity;

    public StoryService(ObjectMapper mapper,
            @Value("${flow-story.data-directory}") String directory,
            @Value("${flow-story.generator}") String generator,
            @Value("${flow-story.node-command}") String nodeCommand) throws IOException {
        this.mapper = mapper;
        this.directory = Path.of(directory).toAbsolutePath().normalize();
        this.generator = Path.of(generator).toAbsolutePath().normalize();
        this.nodeCommand = nodeCommand;
        Files.createDirectories(this.directory);
    }

    public synchronized TaskStatus submit(TaskRequest request) {
        if (requestIds.containsKey(request.requestId())) {
            return tasks.get(requestIds.get(request.requestId()));
        }
        Path root = Path.of(request.root());
        if (!root.isAbsolute() || !Files.isDirectory(root) || !Files.isRegularFile(generator)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "작업 폴더 또는 생성 스크립트를 확인해 주세요.");
        }
        for (String file : request.sourceContents().keySet()) {
            if (!request.changed().contains(file) || Path.of(file).isAbsolute()
                    || !root.resolve(file).normalize().startsWith(root.normalize())) {
                throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "소스 경로가 올바르지 않아요.");
            }
        }
        String id = UUID.randomUUID().toString();
        TaskStatus previousLatest = latestTask;
        update(id, "QUEUED", "설명을 준비하고 있어요.");
        try {
            executor.execute(() -> generate(id, request));
        } catch (RejectedExecutionException exception) {
            tasks.remove(id);
            latestTask = previousLatest;
            throw new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS, "잠시 후 다시 요청해 주세요.");
        }
        requestIds.put(request.requestId(), id);
        return tasks.get(id);
    }

    public TaskStatus status(String id) {
        TaskStatus status = tasks.get(id);
        if (status == null) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "작업을 찾을 수 없어요.");
        return status;
    }

    public TaskStatus latestStatus() { return latestTask; }

    public ActivityStatus latestActivity() { return latestActivity; }

    public synchronized ActivityStatus recordActivity(ActivityUpdate update) {
        if (!"WORKING".equals(update.phase()) && !"FINISHED".equals(update.phase())) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "작업 단계가 올바르지 않아요.");
        }
        int changedCount = update.changed() == null ? 0 : update.changed().stream().distinct().toList().size();
        String message = "WORKING".equals(update.phase())
                ? changedCount == 0 ? "Codex 작업을 감지했어요." : changedCount + "개 파일의 변경을 감지했어요."
                : "Codex 작업이 끝났어요.";
        latestActivity = new ActivityStatus(update.phase(), message, changedCount, Instant.now());
        return latestActivity;
    }

    public synchronized JsonNode latestStory() throws IOException {
        Path file = directory.resolve("story.json");
        if (!Files.exists(file)) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "아직 생성된 이야기가 없어요.");
        return mapper.readTree(file.toFile());
    }

    private void update(String id, String state, String message) {
        TaskStatus status = new TaskStatus(id, state, message, Instant.now());
        tasks.put(id, status);
        if (latestTask == null || id.equals(latestTask.id()) || "QUEUED".equals(state)) {
            latestTask = status;
        }
    }

    private void generate(String id, TaskRequest request) {
        Path taskFile = directory.resolve("task-" + id + ".json");
        Path output = directory.resolve("story-" + id + ".json");
        Path log = directory.resolve("generation-" + id + ".log");
        Process process = null;
        try {
            update(id, "ANALYZING", "이번 변경의 요청·응답 흐름을 읽고 있어요.");
            mapper.writeValue(taskFile.toFile(), request);
            ProcessBuilder builder = new ProcessBuilder(nodeCommand, generator.toString(),
                    taskFile.toString(), "--output", output.toString());
            builder.directory(Path.of(request.root()).toFile());
            builder.environment().put("FLOW_STORY_GENERATING", "1");
            builder.redirectErrorStream(true).redirectOutput(log.toFile());
            process = builder.start();
            if (!process.waitFor(210, TimeUnit.SECONDS)) {
                throw new IOException("생성 시간이 초과됐어요. Codex 로그인과 연결 상태를 확인해 주세요.");
            }
            if (process.exitValue() != 0) {
                throw new IOException("설명 생성에 실패했어요. Codex 로그인과 서버 실행 로그를 확인해 주세요.");
            }
            JsonNode story = mapper.readTree(output.toFile());
            if (!story.path("scenes").isArray() || story.path("scenes").size() < 3) {
                throw new IOException("생성된 이야기 형식을 확인해 주세요.");
            }
            synchronized (this) {
                Files.move(output, directory.resolve("story.json"), StandardCopyOption.REPLACE_EXISTING);
            }
            update(id, "READY", "이야기가 완성됐어요.");
        } catch (Exception exception) {
            if (exception instanceof InterruptedException) Thread.currentThread().interrupt();
            update(id, "FAILED", exception.getMessage());
        } finally {
            if (process != null && process.isAlive()) {
                process.descendants().forEach(ProcessHandle::destroy);
                process.destroyForcibly();
            }
            try { Files.deleteIfExists(taskFile); Files.deleteIfExists(output); }
            catch (IOException ignored) { /* The completed result is stored separately. */ }
        }
    }

    @PreDestroy
    void stop() { executor.shutdownNow(); }
}

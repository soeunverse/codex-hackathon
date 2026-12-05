package com.soeun.flowstory;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotEmpty;
import jakarta.validation.constraints.Size;
import java.util.List;
import java.util.Map;

public record TaskRequest(
        @NotBlank @Size(max = 150) String requestId,
        @NotBlank @Size(max = 4096) String root,
        @NotBlank @Size(max = 20000) String prompt,
        @NotEmpty @Size(max = 100) List<@NotBlank String> changed,
        @NotEmpty @Size(max = 8) Map<String, @Size(max = 12000) String> sourceContents) {
}

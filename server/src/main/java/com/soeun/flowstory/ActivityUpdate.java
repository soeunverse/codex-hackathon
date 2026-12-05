package com.soeun.flowstory;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.List;

public record ActivityUpdate(
        @NotBlank @Size(max = 150) String sessionId,
        @NotBlank @Size(max = 150) String turnId,
        @NotBlank String phase,
        @Size(max = 100) List<@NotBlank String> changed) {
}

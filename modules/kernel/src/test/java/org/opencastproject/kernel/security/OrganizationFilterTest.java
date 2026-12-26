/*
 * Licensed to The Apereo Foundation under one or more contributor license
 * agreements. See the NOTICE file distributed with this work for additional
 * information regarding copyright ownership.
 *
 *
 * The Apereo Foundation licenses this file to you under the Educational
 * Community License, Version 2.0 (the "License"); you may not use this file
 * except in compliance with the License. You may obtain a copy of the License
 * at:
 *
 *   http://opensource.org/licenses/ecl2.txt
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS, WITHOUT
 * WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.  See the
 * License for the specific language governing permissions and limitations under
 * the License.
 *
 */

package org.opencastproject.kernel.security;

import org.opencastproject.security.api.DefaultOrganization;
import org.opencastproject.security.api.OrganizationDirectoryService;
import org.opencastproject.security.api.SecurityService;

import org.easymock.EasyMock;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

import java.net.URL;

import javax.servlet.FilterChain;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

/**
 * Tests the {@link OrganizationFilter}
 */
public class OrganizationFilterTest {

  private OrganizationFilter filter;

  @BeforeEach
  public void setUp() throws Exception {
    OrganizationDirectoryService organizationDirectory = EasyMock.createMock(OrganizationDirectoryService.class);
    EasyMock.expect(organizationDirectory.getOrganization(EasyMock.anyObject(URL.class)))
        .andReturn(new DefaultOrganization()).anyTimes();
    EasyMock.replay(organizationDirectory);

    filter = new OrganizationFilter();
    filter.setOrganizationDirectoryService(organizationDirectory);
    filter.setSecurityService(EasyMock.createNiceMock(SecurityService.class));
  }

  private HttpServletRequest requestFor(String path) {
    HttpServletRequest request = EasyMock.createNiceMock(HttpServletRequest.class);
    EasyMock.expect(request.getRequestURL())
        .andAnswer(() -> new StringBuffer("http://localhost:8080" + path)).anyTimes();
    EasyMock.replay(request);
    return request;
  }

  /** A request with a malformed URL is rejected with a 400 and never reaches the rest of the chain. */
  private void assertRejected(String path) throws Exception {
    HttpServletResponse response = EasyMock.createStrictMock(HttpServletResponse.class);
    response.sendError(EasyMock.eq(HttpServletResponse.SC_BAD_REQUEST), EasyMock.anyString());
    EasyMock.expectLastCall().once();
    FilterChain chain = EasyMock.createStrictMock(FilterChain.class);
    EasyMock.replay(response, chain);

    filter.doFilter(requestFor(path), response, chain);

    EasyMock.verify(response, chain);
  }

  /** A request with a well formed URL is passed on untouched. */
  private void assertAccepted(String path) throws Exception {
    HttpServletRequest request = requestFor(path);
    HttpServletResponse response = EasyMock.createStrictMock(HttpServletResponse.class);
    FilterChain chain = EasyMock.createStrictMock(FilterChain.class);
    chain.doFilter(request, response);
    EasyMock.expectLastCall().once();
    EasyMock.replay(response, chain);

    filter.doFilter(request, response, chain);

    EasyMock.verify(response, chain);
  }

  @Test
  public void testMalformedUrlIsRejected() throws Exception {
    assertRejected("/api/agents/l|||");
    assertRejected("/api/events/a^b");
    assertRejected("/api/events/a{b}");
    assertRejected("/static/video[1].mp4");
    assertRejected("/files/a|b");
  }

  @Test
  public void testWellFormedUrlIsAccepted() throws Exception {
    assertAccepted("/");
    assertAccepted("//");
    assertAccepted("/api/agents/my-capture-agent");
    assertAccepted("/api/agents/l%7C%7C%7C");
    assertAccepted("/staticfiles/my%20file.mp4");
  }
}
